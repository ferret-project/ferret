/**
 * Away from where it belongs: packed with a kit (lib/kits.ts), "in the car", "at the cabin". A state, not a move — the
 * thing's place stays where it belongs, so Put back knows where it goes, and every "what's in the garage" still counts
 * it. Search and Ask see it ("Away: packed for Camping"), so "where's the headlamp?" isn't answered with the garage.
 * A box takes what's in it along. Not for lent things (loans) or things at the shop (repairs).
 */
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { item, tag } from "../db/schema";
import { type Caller, activityRow, activityWrites, itemChanged, itemScope } from "./inventory";
import { locationPath } from "./search-text";
import { batch, inList } from "./sql";

/** These things and, for boxes among them, everything inside (boxes in boxes too, at most 20 deep). */
export async function withContents(v: Caller, itemIds: string[]) {
  const all = new Set(itemIds);
  let frontier = itemIds;
  for (let depth = 0; frontier.length && depth < 20; depth++) {
    const inside = await v.db.select({ id: item.id }).from(item).where(and(itemScope(v), inList(item.containerItemId, frontier)));
    frontier = inside.map((r) => r.id).filter((id) => !all.has(id));
    for (const id of frontier) all.add(id);
  }
  return [...all];
}

/** "Packed for Camping", "Away: in the car". */
function awayWords(note: string | null, kitName: string | null) {
  if (kitName) return note ? `Packed for ${kitName} (${note})` : `Packed for ${kitName}`;
  return note ? `Away: ${note}` : "Away from its place";
}

/**
 * Away from now on: these things (and what's in any box among them), with a note and the kit packed with. Ones already
 * away take the new note and kit, keeping when they left. Returns the ids changed.
 */
export async function setAway(v: Caller, itemIds: string[], note: string | null, kitId: string | null = null) {
  if (!itemIds.length) return [];
  const ids = await withContents(v, itemIds);
  const rows = await v.db.select({ id: item.id, name: item.name, awaySince: item.awaySince }).from(item).where(and(itemScope(v), inList(item.id, ids)));
  if (!rows.length) return [];
  const kitName = kitId ? ((await v.db.select({ name: tag.name }).from(tag).where(and(eq(tag.id, kitId), eq(tag.householdId, v.householdId))))[0]?.name ?? null) : null;
  const now = new Date();
  // Every thing and its history line at once: a kit is packed whole or not at all.
  await batch(v.db, [
    v.db
      .update(item)
      .set({ awaySince: sql`coalesce(${item.awaySince}, ${now.getTime()})`, awayNote: note || null, awayKitId: kitId })
      .where(and(itemScope(v), inList(item.id, rows.map((r) => r.id)))),
    ...activityWrites(v, rows.map((r) => activityRow(v, "item.away", r.id, `${awayWords(note || null, kitName)}: ${r.name}`))),
  ]);
  for (const r of rows) await itemChanged(v, r.id);
  return rows.map((r) => r.id);
}

/** Back where it belongs: no longer away (and what's in any box among them). Returns the ones that were away. */
export async function putBack(v: Caller, itemIds: string[]) {
  if (!itemIds.length) return [];
  const ids = await withContents(v, itemIds);
  const back = await v.db
    .select({ id: item.id, name: item.name, locationId: item.locationId })
    .from(item)
    .where(and(itemScope(v), inList(item.id, ids), isNotNull(item.awaySince)));
  if (!back.length) return [];
  const lines = [];
  for (const r of back) {
    const where = await locationPath(v.db, r.locationId);
    lines.push(activityRow(v, "item.back", r.id, where ? `Put back ${r.name} in ${where}` : `Put back ${r.name}`));
  }
  await batch(v.db, [
    v.db
      .update(item)
      .set({ awaySince: null, awayNote: null, awayKitId: null })
      .where(and(itemScope(v), inList(item.id, back.map((r) => r.id)))),
    ...activityWrites(v, lines),
  ]);
  for (const r of back) await itemChanged(v, r.id);
  return back.map((r) => r.id);
}

/** POST /items/:id/away — one thing (a box with its contents). */
export async function markAway(v: Caller, itemId: string, note: string | null) {
  const [row] = await v.db.select({ id: item.id }).from(item).where(and(eq(item.id, itemId), itemScope(v)));
  if (!row) throw new HTTPException(404, { message: "Item not found" });
  return (await setAway(v, [itemId], note)).length;
}

/** DELETE /items/:id/away — Put back. */
export async function markBack(v: Caller, itemId: string) {
  const [row] = await v.db.select({ id: item.id }).from(item).where(and(eq(item.id, itemId), itemScope(v)));
  if (!row) throw new HTTPException(404, { message: "Item not found" });
  return (await putBack(v, [itemId])).length;
}
