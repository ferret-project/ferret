/**
 * Reading: who in the household is reading what, among the books it owns. A **book** is a thing — one with an ISBN
 * barcode (978, or 979-1…9; 979-0 is ISMN, sheet music) or a book or comic collectible — so a book keeps its place,
 * value, loans and labels like anything else; there is no separate book record. E-book and audiobook copies on reading
 * servers are linked to the thing (lib/reading-servers.ts) and their progress comes here as a format. Merging two things
 * moves their reading with everything else that points at a thing (lib/duplicates.ts), the kept one's rows winning.
 *
 * Each person's rows are their own:
 * - `item_reader`: status (none, reading, finished, abandoned = didn't finish), to-read and rating — to-read and the
 *   rating are private; the household sees status ("Anna is reading").
 * - `reading_progress`: where they are, per format (print, ebook, audio).
 * - `item_read`: one row per read (started, finished, how it ended); re-reads are more rows.
 * None of it goes in the thing's history (household-visible and exported). Viewers may keep their own reading (the
 * routes allow them); read-only keys can't.
 */
import type { ItemReading, ItemReadEntry, ReadingBook, ReadingFormat, ReadingInput, ReadingProgress, ReadingShelves, ReadingStatus, ReadPatch } from "@ferret/shared";
import { and, desc, eq, gte, inArray, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { isBookBarcode, isBookThing } from "@ferret/shared/utils";
import { HTTPException } from "hono/http-exception";
import type { Db } from "../ports";
import { collection, item, itemRead, itemReader, readingProgress, readingServer, readingServerPerson, readingSource } from "../db/schema";
import { user } from "../db/schema/auth";
import { listCollections } from "./collections";
import { continueUrl } from "./reading-servers";
import { todayFor } from "./household-time";
import { asListing, type Caller, itemScope, notFound, withTags } from "./inventory";
import { inList } from "./sql";
import { emitEvent } from "./webhooks";

export { isBookBarcode };

/** A book thing: an ISBN barcode, or a book or comic collectible. */
export function isBook(row: Pick<typeof item.$inferSelect, "barcode" | "collectible">) {
  return isBookThing(row);
}

/** The same in SQL, for lists of book things. */
export const bookCondition: SQL = sql`(
  (length(replace(replace(coalesce(${item.barcode}, ''), '-', ''), ' ', '')) = 13
    and (replace(replace(${item.barcode}, '-', ''), ' ', '') glob '978*' or replace(replace(${item.barcode}, '-', ''), ' ', '') glob '979[1-9]*'))
  or json_extract(${item.collectible}, '$.kind') in ('book', 'comic'))`;

/** A book thing of the household's, by id — gone and wanted ones too (reading outlives the copy; to-read may come first). */
async function bookOf(v: Caller, itemId: string) {
  const [row] = await v.db.select().from(item).where(and(eq(item.id, itemId), itemScope(v, { gone: "include", wanted: "include" })));
  if (!row) throw notFound("Item");
  if (!isBook(row)) throw new HTTPException(409, { message: `${row.name} isn't a book — give it its ISBN, or look it up as a book, first` });
  return row;
}

const progressOut = (p: typeof readingProgress.$inferSelect): ReadingProgress => ({
  format: p.format,
  percent: p.percent,
  page: p.page,
  seconds: p.seconds,
  source: p.source,
  updatedAt: p.updatedAt.toISOString(),
});
const readOut = (r: typeof itemRead.$inferSelect): ItemReadEntry => ({ id: r.id, format: r.format, startedOn: r.startedOn, finishedOn: r.finishedOn, outcome: r.outcome });

/** GET /items/:id/reading */
export async function getReading(v: Caller, itemId: string): Promise<ItemReading> {
  const [row] = await v.db.select().from(item).where(and(eq(item.id, itemId), itemScope(v, { gone: "include", wanted: "include" })));
  if (!row) throw notFound("Item");
  if (!isBook(row)) return { isBook: false, status: "none", toRead: false, rating: null, progress: [], reads: [], timesRead: 0, household: [] };
  const [mine] = await v.db.select().from(itemReader).where(and(eq(itemReader.userId, v.userId), eq(itemReader.itemId, itemId)));
  const progress = await v.db.select().from(readingProgress).where(and(eq(readingProgress.userId, v.userId), eq(readingProgress.itemId, itemId)));
  const reads = await v.db
    .select()
    .from(itemRead)
    .where(and(eq(itemRead.householdId, v.householdId), eq(itemRead.userId, v.userId), eq(itemRead.itemId, itemId)))
    .orderBy(desc(sql`coalesce(${itemRead.finishedOn}, '9999')`), desc(itemRead.createdAt));
  const status = mine?.status ?? "none";
  // Reading it: where to pick it up on a book server (Continue in Kavita), as the Reading screen's Continue does.
  const latest = [...progress].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
  const open = status === "reading" ? (await withOpen<Pick<ReadingBook, "progress" | "open" | "keptBy"> & { item: { id: string } }>(v, [{ item: { id: itemId }, progress: latest ? progressOut(latest) : null }]))[0]?.open : undefined;
  return {
    isBook: true,
    status,
    toRead: mine?.toRead ?? false,
    rating: mine?.rating ?? null,
    progress: progress.map(progressOut),
    reads: reads.map(readOut),
    timesRead: reads.filter((r) => r.outcome === "finished" && r.finishedOn).length,
    household: await othersReading(v, itemId),
    ...(open ? { open } : {}),
  };
}

/** Everyone else's status on this book (to-read and ratings stay private). */
async function othersReading(v: Caller, itemId: string): Promise<ItemReading["household"]> {
  const rows = await v.db
    .select({ userId: itemReader.userId, name: user.name, status: itemReader.status })
    .from(itemReader)
    .innerJoin(user, eq(user.id, itemReader.userId))
    .where(and(eq(itemReader.householdId, v.householdId), eq(itemReader.itemId, itemId), ne(itemReader.userId, v.userId), ne(itemReader.status, "none")));
  if (!rows.length) return [];
  const last = await v.db
    .select()
    .from(itemRead)
    .where(and(eq(itemRead.householdId, v.householdId), eq(itemRead.itemId, itemId), inList(itemRead.userId, rows.map((r) => r.userId))))
    .orderBy(desc(itemRead.createdAt));
  return rows.map((r) => {
    const read = last.find((x) => x.userId === r.userId);
    return { name: r.name, status: r.status, format: read?.format ?? null, finishedOn: r.status === "finished" ? (read?.finishedOn ?? null) : null };
  });
}

/** The person's open read of this book (started, not ended), if any. */
async function openRead(v: Caller, itemId: string) {
  const [row] = await v.db
    .select()
    .from(itemRead)
    .where(and(eq(itemRead.householdId, v.householdId), eq(itemRead.userId, v.userId), eq(itemRead.itemId, itemId), isNull(itemRead.finishedOn)))
    .orderBy(desc(itemRead.createdAt))
    .limit(1);
  return row ?? null;
}

/**
 * PUT /items/:id/reading — the person's own reading. Starting opens a read; finishing or giving up closes it (or records
 * a read that was never started here); progress without a read under way starts one. `source` is where progress came
 * from ("hand", or a reading server's kind — then the server wins).
 */
export async function setReading(v: Caller, itemId: string, input: ReadingInput, source = "hand"): Promise<ItemReading> {
  const book = await bookOf(v, itemId);
  const day = input.on ?? todayFor(v);
  const format: ReadingFormat = input.format ?? "print";
  const [mine] = await v.db.select().from(itemReader).where(and(eq(itemReader.userId, v.userId), eq(itemReader.itemId, itemId)));
  let status: ReadingStatus = mine?.status ?? "none";
  const hasProgress = input.percent != null || input.page != null || input.seconds != null;

  if (hasProgress) {
    const values = { percent: input.percent ?? null, page: input.page ?? null, seconds: input.seconds ?? null, source, updatedAt: new Date() };
    await v.db
      .insert(readingProgress)
      .values({ householdId: v.householdId, userId: v.userId, itemId, format, ...values })
      .onConflictDoUpdate({ target: [readingProgress.userId, readingProgress.itemId, readingProgress.format], set: values });
  }
  let next: ReadingStatus | undefined = input.status;
  if (!next && hasProgress && status !== "reading") next = "reading";
  if (!next && hasProgress && input.percent === 100) next = "finished";

  let finished = false;
  if (next && next !== status) {
    const open = await openRead(v, itemId);
    if (next === "reading") {
      if (!open) await v.db.insert(itemRead).values({ householdId: v.householdId, userId: v.userId, itemId, format, startedOn: day });
    } else if (next === "finished" || next === "abandoned") {
      if (open) await v.db.update(itemRead).set({ finishedOn: day, outcome: next, ...(input.format ? { format } : {}) }).where(eq(itemRead.id, open.id));
      else await v.db.insert(itemRead).values({ householdId: v.householdId, userId: v.userId, itemId, format, finishedOn: day, outcome: next });
      finished = next === "finished";
    } else if (next === "none" && open) {
      // Not reading it after all: a read that was only started is dropped.
      await v.db.delete(itemRead).where(eq(itemRead.id, open.id));
    }
    status = next;
  }

  // Progress in another format than the open read's (started as a printed copy, now reading the e-book): the read takes
  // that format, unless it has progress of its own in its first one (then the person reads both).
  if (hasProgress && input.format && status === "reading") {
    const open = await openRead(v, itemId);
    if (open && open.format !== format) {
      const [own] = await v.db
        .select({ format: readingProgress.format })
        .from(readingProgress)
        .where(and(eq(readingProgress.userId, v.userId), eq(readingProgress.itemId, itemId), eq(readingProgress.format, open.format)));
      if (!own) await v.db.update(itemRead).set({ format }).where(eq(itemRead.id, open.id));
    }
  }

  const set = {
    status,
    ...(input.toRead !== undefined ? { toRead: input.toRead } : {}),
    // Starting it takes it off the to-read list.
    ...(status === "reading" && input.toRead === undefined ? { toRead: false } : {}),
    ...(input.rating !== undefined ? { rating: input.rating } : {}),
    updatedAt: new Date(),
  };
  await v.db
    .insert(itemReader)
    .values({ householdId: v.householdId, userId: v.userId, itemId, toRead: false, ...set })
    .onConflictDoUpdate({ target: [itemReader.userId, itemReader.itemId], set });

  if (finished) {
    // No rating or notes: webhooks carry the household's view (status), never what's private.
    await emitEvent(v, "book.finished", async () => {
      const [who] = await v.db.select({ name: user.name }).from(user).where(eq(user.id, v.userId));
      return { item: { id: book.id, name: book.name }, person: who?.name ?? null, format: input.format ?? (await lastFormat(v, itemId)) ?? format, finishedOn: day };
    });
  }
  return getReading(v, itemId);
}

async function lastFormat(v: Caller, itemId: string) {
  const [r] = await v.db
    .select({ format: itemRead.format })
    .from(itemRead)
    .where(and(eq(itemRead.userId, v.userId), eq(itemRead.itemId, itemId)))
    .orderBy(desc(itemRead.createdAt))
    .limit(1);
  return r?.format ?? null;
}

async function ownRead(v: Caller, itemId: string, readId: string) {
  const [row] = await v.db
    .select()
    .from(itemRead)
    .where(and(eq(itemRead.id, readId), eq(itemRead.itemId, itemId), eq(itemRead.householdId, v.householdId), eq(itemRead.userId, v.userId)));
  if (!row) throw notFound("Read");
  return row;
}

/** After a read is edited or removed, the person's status follows their newest read. */
async function settleStatus(v: Caller, itemId: string) {
  const [newest] = await v.db
    .select()
    .from(itemRead)
    .where(and(eq(itemRead.householdId, v.householdId), eq(itemRead.userId, v.userId), eq(itemRead.itemId, itemId)))
    .orderBy(desc(sql`coalesce(${itemRead.finishedOn}, '9999')`), desc(itemRead.createdAt))
    .limit(1);
  const status: ReadingStatus = !newest ? "none" : newest.finishedOn ? newest.outcome : "reading";
  await v.db
    .update(itemReader)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(itemReader.userId, v.userId), eq(itemReader.itemId, itemId)));
}

/** PATCH /items/:id/reads/:readId — the person's own read, corrected. */
export async function editRead(v: Caller, itemId: string, readId: string, input: ReadPatch) {
  await bookOf(v, itemId);
  const row = await ownRead(v, itemId, readId);
  const startedOn = input.startedOn !== undefined ? input.startedOn : row.startedOn;
  const finishedOn = input.finishedOn !== undefined ? input.finishedOn : row.finishedOn;
  if (startedOn && finishedOn && startedOn > finishedOn) throw new HTTPException(422, { message: "It can't end before it started" });
  await v.db
    .update(itemRead)
    .set({ startedOn, finishedOn, ...(input.format ? { format: input.format } : {}), ...(input.outcome ? { outcome: input.outcome } : {}) })
    .where(eq(itemRead.id, readId));
  await settleStatus(v, itemId);
  return getReading(v, itemId);
}

/** DELETE /items/:id/reads/:readId */
export async function deleteRead(v: Caller, itemId: string, readId: string) {
  await bookOf(v, itemId);
  await ownRead(v, itemId, readId);
  await v.db.delete(itemRead).where(eq(itemRead.id, readId));
  await settleStatus(v, itemId);
  return getReading(v, itemId);
}

const SHELF = 24;

/** The person's reading of these things, as Reading screen books (in the order given). */
/**
 * Continue's "pick it up" link: the book's copy in the format the person is furthest along in, on the server their
 * progress came from first, then one that keeps their place (their own key), then any — with a link to open.
 */
async function withOpen<B extends { item: { id: string }; progress: ReadingBook["progress"]; open?: ReadingBook["open"]; keptBy?: ReadingBook["keptBy"] }>(v: Caller, books: B[]): Promise<B[]> {
  if (!books.length) return books;
  const copies = await v.db
    .select({ source: readingSource, kind: readingServer.kind, name: readingServer.name, url: readingServer.url, serverId: readingServer.id })
    .from(readingSource)
    .innerJoin(readingServer, eq(readingServer.id, readingSource.serverId))
    .where(and(eq(readingSource.householdId, v.householdId), inList(readingSource.itemId, books.map((b) => b.item.id)), isNull(readingSource.goneSince)));
  if (!copies.length) return books;
  const keeping = new Set(
    (await v.db.select({ serverId: readingServerPerson.serverId }).from(readingServerPerson).where(eq(readingServerPerson.userId, v.userId))).map((p) => p.serverId),
  );
  return books.map((b) => {
    const want = b.progress?.format;
    const kept = [...new Map(copies.filter((c) => c.source.itemId === b.item.id && keeping.has(c.serverId)).map((c) => [c.serverId, { id: c.serverId, name: c.name }])).values()];
    b = kept.length ? { ...b, keptBy: kept } : b;
    const fits = copies.filter((c) => c.source.itemId === b.item.id && (!want || want === "print" || (c.source.format === "audio") === (want === "audio")));
    const rank = (c: (typeof copies)[number]) => (b.progress && c.kind === b.progress.source ? 2 : 0) + (keeping.has(c.serverId) ? 1 : 0);
    for (const c of fits.sort((x, y) => rank(y) - rank(x))) {
      const url = continueUrl({ url: c.url, kind: c.kind }, c.source);
      if (url) return { ...b, open: { url, server: c.name, format: c.source.format } };
    }
    return b;
  });
}

async function asBooks(v: Caller, rows: (typeof item.$inferSelect)[]): Promise<ReadingBook[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const listed = await asListing(v, await withTags(v, rows));
  const [mine, progress, reads, others] = await Promise.all([
    v.db.select().from(itemReader).where(and(eq(itemReader.userId, v.userId), inList(itemReader.itemId, ids))),
    v.db.select().from(readingProgress).where(and(eq(readingProgress.userId, v.userId), inList(readingProgress.itemId, ids))),
    v.db
      .select()
      .from(itemRead)
      .where(and(eq(itemRead.householdId, v.householdId), eq(itemRead.userId, v.userId), inList(itemRead.itemId, ids), isNotNull(itemRead.finishedOn)))
      .orderBy(desc(itemRead.finishedOn)),
    v.db
      .select({ itemId: itemReader.itemId, name: user.name })
      .from(itemReader)
      .innerJoin(user, eq(user.id, itemReader.userId))
      .where(and(eq(itemReader.householdId, v.householdId), inList(itemReader.itemId, ids), ne(itemReader.userId, v.userId), eq(itemReader.status, "reading"))),
  ]);
  return listed.map((it) => {
    const me = mine.find((m) => m.itemId === it.id);
    const mineProgress = progress.filter((p) => p.itemId === it.id).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    return {
      item: it as unknown as ReadingBook["item"],
      status: me?.status ?? "none",
      toRead: me?.toRead ?? false,
      progress: mineProgress[0] ? progressOut(mineProgress[0]) : null,
      finishedOn: reads.find((r) => r.itemId === it.id)?.finishedOn ?? null,
      alsoReading: others.filter((o) => o.itemId === it.id).map((o) => o.name),
    };
  });
}

/** Rows of these ids, kept in the given order. */
async function itemsInOrder(v: Caller, ids: string[]) {
  if (!ids.length) return [];
  const rows = await v.db.select().from(item).where(and(itemScope(v, { gone: "include", wanted: "include" }), inList(item.id, ids)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((i) => byId.get(i)).filter((r): r is typeof item.$inferSelect => Boolean(r));
}

/** GET /reading — the Reading screen: the person's shelves, the household's series, and who's read how much this year. */
export async function readingShelves(v: Caller): Promise<ReadingShelves> {
  const year = Number(todayFor(v).slice(0, 4));
  const yearStart = `${year}-01-01`;
  const [reading, toRead, finished, recent, counts] = await Promise.all([
    v.db
      .select({ itemId: itemReader.itemId })
      .from(itemReader)
      .where(and(eq(itemReader.householdId, v.householdId), eq(itemReader.userId, v.userId), eq(itemReader.status, "reading")))
      .orderBy(desc(itemReader.updatedAt))
      .limit(SHELF),
    v.db
      .select({ itemId: itemReader.itemId })
      .from(itemReader)
      .where(and(eq(itemReader.householdId, v.householdId), eq(itemReader.userId, v.userId), eq(itemReader.toRead, true), inArray(itemReader.status, ["none", "abandoned"])))
      .orderBy(desc(itemReader.updatedAt))
      .limit(SHELF),
    v.db
      .select({ itemId: itemRead.itemId, finishedOn: itemRead.finishedOn })
      .from(itemRead)
      .where(and(eq(itemRead.householdId, v.householdId), eq(itemRead.userId, v.userId), eq(itemRead.outcome, "finished"), gte(itemRead.finishedOn, yearStart)))
      .orderBy(desc(itemRead.finishedOn)),
    v.db.select().from(item).where(and(itemScope(v), bookCondition)).orderBy(desc(item.createdAt), desc(sql`${item}.rowid`)).limit(SHELF * 2),
    v.db
      .select({ name: user.name, n: sql<number>`count(*)` })
      .from(itemRead)
      .innerJoin(user, eq(user.id, itemRead.userId))
      .where(and(eq(itemRead.householdId, v.householdId), eq(itemRead.outcome, "finished"), gte(itemRead.finishedOn, yearStart)))
      .groupBy(itemRead.userId, user.name),
  ]);
  const finishedIds = [...new Set(finished.map((f) => f.itemId))];
  // Series: collections whose things are numbered.
  const numbered = await v.db
    .selectDistinct({ collectionId: item.collectionId })
    .from(item)
    .where(and(itemScope(v, { wanted: "include" }), isNotNull(item.collectionId), or(isNotNull(item.collectionNumber), isNotNull(item.collectionLabel))));
  const numberedIds = new Set(numbered.map((n) => n.collectionId));
  // …and those linked to a catalog series (Hardcover, Comic Vine), with how many volumes are out.
  const linked = await v.db
    .select({ id: collection.id, series: collection.series })
    .from(collection)
    .where(and(eq(collection.householdId, v.householdId), isNull(collection.deletedAt), isNotNull(collection.series)));
  const linkOf = new Map(linked.map((l) => [l.id, l.series]));
  const series = (await listCollections(v))
    .filter((c) => numberedIds.has(c.id) || linkOf.get(c.id))
    .map((c) => {
      const link = linkOf.get(c.id);
      return { id: c.id, name: c.name, owned: c.owned, wanted: c.wanted, photoId: c.photoId, total: link?.known.length || null, followed: link?.followed ?? false };
    });
  return {
    continue: await withOpen(v, await asBooks(v, await itemsInOrder(v, reading.map((r) => r.itemId)))),
    toRead: await asBooks(v, await itemsInOrder(v, toRead.map((r) => r.itemId))),
    readThisYear: { year, count: finished.length, books: await asBooks(v, await itemsInOrder(v, finishedIds.slice(0, SHELF))) },
    series,
    // Books already on Continue aren't shown again under Recently added.
    recent: await asBooks(v, recent.filter((r) => !reading.some((x) => x.itemId === r.id)).slice(0, SHELF)),
    household: counts.map((c) => ({ name: c.name, count: Number(c.n) })).sort((a, b) => b.count - a.count),
  };
}

/** For Ask and MCP: the person's reading in a few lines (what they're reading, recently finished, to read). */
export async function readingSummary(v: Caller) {
  const shelves = await readingShelves(v);
  const line = (b: ReadingBook) => ({
    id: b.item.id,
    name: b.item.name,
    ...(b.item.brand ? { by: b.item.brand } : {}),
    ...(b.progress?.percent != null ? { percent: b.progress.percent } : {}),
    ...(b.progress ? { format: b.progress.format } : {}),
    ...(b.finishedOn ? { finishedOn: b.finishedOn } : {}),
  });
  return {
    reading: shelves.continue.map(line),
    toRead: shelves.toRead.map(line),
    finishedThisYear: { year: shelves.readThisYear.year, count: shelves.readThisYear.count, books: shelves.readThisYear.books.map(line) },
  };
}

/**
 * For Ask (lib/ask.ts): the asker's own reading, one source per book — newest first — so "what was I reading last
 * spring?" or "have I read Dune?" can be answered and cite the book. Others' reading and to-read stay out.
 */
export async function readingSources(v: Caller, max = 40) {
  const reads = await v.db
    .select({ r: itemRead, name: item.name, by: item.brand })
    .from(itemRead)
    .innerJoin(item, eq(item.id, itemRead.itemId))
    .where(and(eq(itemRead.householdId, v.householdId), eq(itemRead.userId, v.userId), isNull(item.deletedAt)))
    .orderBy(desc(sql`coalesce(${itemRead.finishedOn}, ${itemRead.startedOn}, '9999')`));
  const byItem = new Map<string, { name: string; by: string | null; lines: string[] }>();
  for (const { r, name, by } of reads) {
    const entry = byItem.get(r.itemId) ?? { name, by, lines: [] };
    const how = r.format === "audio" ? "listened to the audiobook" : r.format === "ebook" ? "read the e-book" : "read the printed copy";
    entry.lines.push(
      r.finishedOn
        ? `${r.outcome === "abandoned" ? "stopped without finishing" : "finished"} on ${r.finishedOn}${r.startedOn ? ` (started ${r.startedOn})` : ""} — ${how}`
        : `reading it now${r.startedOn ? `, since ${r.startedOn}` : ""} — ${how}`,
    );
    byItem.set(r.itemId, entry);
  }
  return [...byItem.entries()].slice(0, max).map(([id, e]) => ({
    item: { id, name: e.name },
    text: `The person asking, about the book ${e.name}${e.by ? ` by ${e.by}` : ""}: ${e.lines.join("; ")}.`,
  }));
}

/** Someone left the household: their reading there goes (account deletion cascades the rest). */
export async function forgetReading(db: Db, householdId: string, userId: string) {
  await db.delete(itemReader).where(and(eq(itemReader.householdId, householdId), eq(itemReader.userId, userId)));
  await db.delete(readingProgress).where(and(eq(readingProgress.householdId, householdId), eq(readingProgress.userId, userId)));
  await db.delete(itemRead).where(and(eq(itemRead.householdId, householdId), eq(itemRead.userId, userId)));
  // Their own keys on the household's book servers (lib/reading-servers.ts).
  await db.delete(readingServerPerson).where(and(eq(readingServerPerson.householdId, householdId), eq(readingServerPerson.userId, userId)));
}
