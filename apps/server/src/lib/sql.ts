/** SQL helpers that work the same on every SQLite Ferret runs on (libSQL, and others with tighter limits). */
import { type AnyColumn, getTableColumns, is, SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import type { Db } from "../ports";

/**
 * `column IN (values)`, with the whole list bound as one value (a JSON array, read back by `json_each`) instead of one
 * parameter per entry: some SQLite databases allow only 100 bound parameters a query, and a household can have more rooms, things or files
 * than that. Use it for any list that grows with the household; a short fixed list can stay `inArray`.
 */
export const inList = (column: AnyColumn | SQL, values: readonly (string | number)[]): SQL =>
  values.length ? sql`${column} in (select value from json_each(${JSON.stringify(values)}))` : sql`0`;

/** A write that can go in a batch: a Drizzle insert, update or delete, not yet awaited. */
export type Write = BatchItem<"sqlite">;

/**
 * Runs these writes all or nothing: if one fails, none of them happened. One implicit transaction on every SQLite
 * driver Ferret supports (some refuse an explicit BEGIN, so there are no transactions otherwise). Rules:
 * - only writes, built before the call: nothing can be read between them, so read and decide first;
 * - Drizzle query builders, never `db.run(sql…)` with bound values (some drivers' batches can't bind those);
 * - the 100-parameter limit is per statement, not per batch;
 * - nothing that calls out (search, webhooks, push, files): those go after it.
 * Results come back in order, as each statement would have returned them.
 */
export async function batch(db: Db, writes: Write[]): Promise<unknown[]> {
  if (!writes.length) return [];
  const runner = db as unknown as { batch?: (w: [Write, ...Write[]]) => Promise<unknown[]> };
  if (typeof runner.batch !== "function") throw new Error("This database driver can't run a batch");
  return runner.batch(writes as [Write, ...Write[]]);
}

/**
 * An insert of one row that lands only when `condition` holds as it runs — e.g. `sql\`changes() > 0\``, so a log row
 * goes in only if the update before it in the same batch changed something. Columns left out get their defaults
 * ($defaultFn, or the column's default), as an ordinary insert would.
 */
export function insertWhere<T extends SQLiteTable>(db: Db, table: T, values: T["$inferInsert"], condition: SQL) {
  const columns = getTableColumns(table) as Record<string, SQLiteColumn>;
  const given = values as Record<string, unknown>;
  const fields = Object.fromEntries(
    Object.entries(columns).map(([key, column]) => {
      let value = given[key];
      if (value === undefined) value = column.defaultFn ? column.defaultFn() : column.default;
      if (is(value, SQL)) return [key, sql`${value}`.as(key)];
      return [key, value == null ? sql`null`.as(key) : sql`${column.mapToDriverValue(value)}`.as(key)];
    }),
  );
  return db.insert(table).select(db.select(fields).from(sql`(select 1)`).where(condition) as never);
}
