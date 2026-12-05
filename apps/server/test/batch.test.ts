import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { activity, item, itemView } from "../src/db/schema";
import { batch, insertWhere } from "../src/lib/sql";
import { setup } from "./helpers";

const view = (u: { as: (path: string, init?: RequestInit) => Response | Promise<Response> }, id: string) =>
  u.as(`/api/v1/items/${id}/viewed`, { method: "POST" });

describe("grouped writes", () => {
  it("are all or nothing: one failing write undoes the ones before it", async () => {
    const { db, user } = await setup();
    const pat = await user("pat");
    const drill = await pat.addItem({ name: "Drill" });
    const [row] = await db.select({ householdId: item.householdId }).from(item).where(eq(item.id, drill.id));
    const line = { householdId: row!.householdId, action: "test.line", entityType: "test", entityId: drill.id, summary: "batch" };
    await expect(
      batch(db, [
        db.update(item).set({ name: "Renamed" }).where(eq(item.id, drill.id)),
        db.insert(activity).values({ ...line, id: "same" }),
        db.insert(activity).values({ ...line, id: "same" }), // the same id twice: this one fails
      ]),
    ).rejects.toThrow();
    const [after] = await db.select({ name: item.name }).from(item).where(eq(item.id, drill.id));
    expect(after!.name).toBe("Drill");
    expect(await db.select().from(activity).where(eq(activity.action, "test.line"))).toHaveLength(0);
  });

  it("insert a guarded row only when the update before it changed something", async () => {
    const { db, user } = await setup();
    const pat = await user("pat");
    const drill = await pat.addItem({ name: "Drill", quantity: 2 });
    const [row] = await db.select({ householdId: item.householdId }).from(item).where(eq(item.id, drill.id));
    const line = (summary: string) => ({ householdId: row!.householdId, action: "test.line", entityType: "test", entityId: drill.id, summary });
    const changed = sql`changes() > 0`;
    await batch(db, [db.update(item).set({ quantity: 5 }).where(and(eq(item.id, drill.id), eq(item.quantity, 9))), insertWhere(db, activity, line("missed"), changed)]);
    await batch(db, [db.update(item).set({ quantity: 5 }).where(and(eq(item.id, drill.id), eq(item.quantity, 2))), insertWhere(db, activity, line("landed"), changed)]);
    const lines = await db.select().from(activity).where(eq(activity.action, "test.line"));
    expect(lines.map((l) => l.summary)).toEqual(["landed"]);
    expect(lines[0]!.id).toMatch(/^[0-9a-f-]{36}$/); // defaults filled in, as an ordinary insert would
    expect(lines[0]!.createdAt).toBeInstanceOf(Date);
  });

  it("merging moves rows that would clash under a unique rule by keeping the kept one's", async () => {
    const { db, user } = await setup();
    const pat = await user("pat");
    const keep = await pat.addItem({ name: "Drill" });
    const gone = await pat.addItem({ name: "drill" });
    await view(pat, keep.id);
    await view(pat, gone.id); // item_view's key is (person, item): both rows can't point at the kept one
    const res = await pat.as(`/api/v1/items/${keep.id}/merge`, { method: "POST", body: JSON.stringify({ from: gone.id }) });
    expect(res.status).toBe(200);
    const views = await db.select().from(itemView);
    expect(views.map((v) => v.itemId)).toEqual([keep.id]);
    const [old] = await db.select({ deletedAt: item.deletedAt, mergedIntoId: item.mergedIntoId }).from(item).where(eq(item.id, gone.id));
    expect(old).toMatchObject({ mergedIntoId: keep.id });
    expect(old!.deletedAt).toBeInstanceOf(Date);
  });

  it("a stock change writes the count, its change and its history line together", async () => {
    const { db, user } = await setup();
    const pat = await user("pat");
    const batteries = await pat.addItem({ name: "AA batteries", quantity: 4 });
    const res = await pat.as(`/api/v1/items/${batteries.id}/stock`, { method: "POST", body: JSON.stringify({ delta: -1 }) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { quantity: number; movementId: string };
    expect(body.quantity).toBe(3);
    const lines = await db.select({ summary: activity.summary }).from(activity).where(and(eq(activity.itemId, batteries.id), eq(activity.action, "item.stock")));
    expect(lines.map((l) => l.summary)).toEqual(["Used 1 AA batteries (3 left)"]);
    // Undo finds the change by the id the batch gave it.
    expect((await pat.as(`/api/v1/stock/movements/${body.movementId}/undo`, { method: "POST" })).status).toBe(200);
  });
});
