/**
 * Kits: a tag used as one (`tag.kit`) — the camping gear, the emergency kit, the Christmas lights: things that go
 * together, wherever each is kept. Not a place (each thing keeps its own) and not a collection (one per thing, a set
 * to complete). Pack marks its things away (lib/away.ts) with the kit; Unpack puts them back, each to where it belongs.
 * Check the kit ticks through them with the room review's Still here / Can't find it (lib/sightings.ts) and then says
 * how it went. Wanted things with the tag are what's still to get — on the Shopping list too (lib/stock.ts).
 */
import type { ItemListing, Kit, KitCheckedInput, KitPackInput, KitSummary, KitUnpackInput } from "@ferret/shared";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { item, itemTag, tag } from "../db/schema";
import { putBack, setAway } from "./away";
import { asListing, type Caller, itemScope, logActivity, withTags } from "./inventory";
import { inList } from "./sql";
import { emitEvent } from "./webhooks";

async function kitTag(v: Caller, id: string) {
  const [row] = await v.db.select().from(tag).where(and(eq(tag.id, id), eq(tag.householdId, v.householdId), eq(tag.kit, true)));
  if (!row) throw new HTTPException(404, { message: "Kit not found" });
  return row;
}

/** The kit's things: owned (or, `wanted: "only"`, still to get), by name. */
async function membersOf(v: Caller, kitId: string, wanted?: "only") {
  return v.db
    .select({ item })
    .from(item)
    .innerJoin(itemTag, and(eq(itemTag.itemId, item.id), eq(itemTag.tagId, kitId)))
    .where(itemScope(v, wanted ? { wanted } : {}))
    .orderBy(asc(item.name))
    .then((rows) => rows.map((r) => r.item));
}

function summaryOf(row: typeof tag.$inferSelect, owned: (typeof item.$inferSelect)[], toGet: number): KitSummary {
  return {
    id: row.id,
    name: row.name,
    things: owned.length,
    packed: owned.filter((i) => i.awaySince && i.awayKitId === row.id).length,
    toGet,
    checkedAt: row.kitCheckedAt?.toISOString() ?? null,
  };
}

/** GET /kits — every kit, with how much of it is packed. */
export async function listKits(v: Caller): Promise<KitSummary[]> {
  const kits = await v.db.select().from(tag).where(and(eq(tag.householdId, v.householdId), eq(tag.kit, true))).orderBy(asc(tag.name));
  const out: KitSummary[] = [];
  for (const k of kits) out.push(summaryOf(k, await membersOf(v, k.id), (await membersOf(v, k.id, "only")).length));
  return out;
}

/** GET /kits/:id */
export async function getKit(v: Caller, id: string): Promise<Kit> {
  const row = await kitTag(v, id);
  const [owned, wanted] = await Promise.all([membersOf(v, id), membersOf(v, id, "only")]);
  const packedRows = owned.filter((i) => i.awaySince && i.awayKitId === id).sort((a, b) => b.awaySince!.getTime() - a.awaySince!.getTime());
  const listed = await asListing(v, await withTags(v, owned));
  return {
    ...summaryOf(row, owned, wanted.length),
    items: listed.map((i) => ({ ...i, packed: Boolean(i.awaySince && i.awayKitId === id) })) as unknown as Kit["items"],
    wanted: (await asListing(v, await withTags(v, wanted))) as unknown as ItemListing[],
    packedNote: packedRows[0]?.awayNote ?? null,
    packedSince: packedRows.at(-1)?.awaySince?.toISOString() ?? null,
  };
}

/** Kit things (or things packed with it) among these ids — anything else is refused, so a kit can't reach past itself. */
function only(ids: string[] | undefined, allowed: string[]) {
  if (!ids) return allowed;
  const ok = new Set(allowed);
  const stray = ids.filter((i) => !ok.has(i));
  if (stray.length) throw new HTTPException(400, { message: "Some of those things aren't in this kit" });
  return [...new Set(ids)];
}

/** POST /kits/:id/pack — these things (default: everything not packed yet) are away with the kit. */
export async function packKit(v: Caller, id: string, input: KitPackInput) {
  const row = await kitTag(v, id);
  const owned = await membersOf(v, id);
  const ids = only(input.itemIds, input.itemIds ? owned.map((i) => i.id) : owned.filter((i) => !(i.awaySince && i.awayKitId === id)).map((i) => i.id));
  const changed = await setAway(v, ids, input.note ?? null, id);
  if (changed.length) {
    await logActivity(v, "kit.pack", id, `Packed ${changed.length === 1 ? "1 thing" : `${changed.length} things`} for ${row.name}${input.note ? ` (${input.note})` : ""}`);
    // No note: webhooks never carry what people wrote (the help's promise).
    await emitEvent(v, "kit.packed", async () => ({ kit: { id, name: row.name }, items: await namesOf(v, changed) }));
  }
  return getKit(v, id);
}

/** POST /kits/:id/unpack — these things (default: everything packed with the kit) are back where they belong. */
export async function unpackKit(v: Caller, id: string, input: KitUnpackInput) {
  const row = await kitTag(v, id);
  const packed = await v.db
    .select({ id: item.id })
    .from(item)
    .where(and(itemScope(v), eq(item.awayKitId, id), isNotNull(item.awaySince)));
  const owned = await membersOf(v, id);
  const ids = only(input.itemIds, input.itemIds ? [...new Set([...packed.map((p) => p.id), ...owned.map((i) => i.id)])] : packed.map((p) => p.id));
  const back = await putBack(v, ids);
  if (back.length) {
    await logActivity(v, "kit.unpack", id, `Unpacked ${back.length === 1 ? "1 thing" : `${back.length} things`} from ${row.name}`);
    await emitEvent(v, "kit.unpacked", async () => ({ kit: { id, name: row.name }, items: await namesOf(v, back) }));
  }
  return getKit(v, id);
}

/** POST /kits/:id/checked — a check of the kit finished: when, and how it went (each thing was marked as it was ticked). */
export async function kitChecked(v: Caller, id: string, input: KitCheckedInput) {
  const row = await kitTag(v, id);
  await v.db.update(tag).set({ kitCheckedAt: new Date() }).where(eq(tag.id, id));
  const total = input.here + input.missing;
  await logActivity(v, "kit.check", id, `Checked ${row.name}: ${input.here} of ${total} there${input.missing ? `, ${input.missing} can't be found` : ""}`);
  return getKit(v, id);
}

async function namesOf(v: Caller, ids: string[]) {
  const rows = await v.db.select({ id: item.id, name: item.name }).from(item).where(and(eq(item.householdId, v.householdId), inList(item.id, ids)));
  return rows.map((r) => ({ id: r.id, name: r.name }));
}
