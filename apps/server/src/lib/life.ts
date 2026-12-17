/**
 * A thing's life: what happened to it, dated by when it happened (not when someone typed it in), oldest first, then
 * what's ahead. Bought, installed, its photos by the day they were taken (else added), dated notes, moves, warranties, repairs,
 * maintenance done, claims, loans, gone — then return by, warranty ends, maintenance due and when it's likely due for
 * replacement (lib/lifespans.ts). Read from the records themselves, so it needs nothing kept in step. Its history
 * (lib/history.ts) stays the record of edits; moves come from it, as moving a thing in Ferret is when it moved.
 *
 * Dated notes live here too: a note on a day ("anode rod looked worn"), beside the item's own `notes` (always true of it).
 */
import type { ItemLife, ItemLifeEvent, ItemNote, ItemNoteInput, ItemNotePatch } from "@ferret/shared";
import { and, asc, desc, eq, isNull, like } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { activity, attachment, item, itemNote, loan, maintenanceLog, maintenanceTask, repair, warranty, warrantyClaim } from "../db/schema";
import { todayFor } from "./household-time";
import { type Caller, itemChanged, itemScope, logActivity, notFound, refuseDelete } from "./inventory";
import { itemLifespan } from "./lifespans";

/** Photos shown with one moment at most. */
const PHOTOS_EACH = 6;
/** Upcoming maintenance shown at most (the soonest). */
const TASKS_AHEAD = 3;

async function thingOf(v: Caller, itemId: string) {
  const [row] = await v.db.select().from(item).where(and(eq(item.id, itemId), itemScope(v, { gone: "include" })));
  if (!row) throw notFound("Item");
  return row;
}

/** "Moved Drill: Garage → Basement; brand set to…" → "Garage → Basement". */
export function moveOf(summary: string) {
  const arrow = summary.indexOf(" → ");
  if (!summary.startsWith("Moved ") || arrow < 0) return null;
  const start = summary.lastIndexOf(": ", arrow);
  if (start < 0) return null;
  const end = summary.indexOf("; ", arrow);
  return summary.slice(start + 2, end < 0 ? undefined : end);
}

export async function itemLife(v: Caller, itemId: string): Promise<ItemLife> {
  const it = await thingOf(v, itemId);
  const today = todayFor(v);
  const events: ItemLifeEvent[] = [];
  // Something on the want list hasn't started its life here yet.
  if (it.wanted) return { today, events };
  const mine = (t: { householdId: AnySQLiteColumn; itemId: AnySQLiteColumn }) => and(eq(t.householdId, v.householdId), eq(t.itemId, itemId));
  const [photos, notes, moves, warranties, claims, fixes, tasks, done, loans] = await Promise.all([
    v.db
      .select({ id: attachment.id, createdAt: attachment.createdAt, takenOn: attachment.takenOn, repairId: attachment.repairId, doneId: attachment.doneId })
      .from(attachment)
      .where(and(mine(attachment), eq(attachment.kind, "photo"), isNull(attachment.deletedAt)))
      .orderBy(desc(attachment.createdAt)),
    v.db.select().from(itemNote).where(and(mine(itemNote), isNull(itemNote.deletedAt))).orderBy(asc(itemNote.on), asc(itemNote.createdAt)),
    v.db
      .select({ summary: activity.summary, createdAt: activity.createdAt })
      .from(activity)
      .where(and(mine(activity), eq(activity.action, "item.update"), like(activity.summary, "Moved %")))
      .orderBy(asc(activity.createdAt)),
    v.db.select().from(warranty).where(and(mine(warranty), isNull(warranty.deletedAt))),
    v.db.select().from(warrantyClaim).where(and(mine(warrantyClaim), isNull(warrantyClaim.deletedAt))),
    v.db.select().from(repair).where(and(mine(repair), isNull(repair.deletedAt))),
    v.db.select().from(maintenanceTask).where(and(mine(maintenanceTask), isNull(maintenanceTask.deletedAt))),
    v.db
      .select({ log: maintenanceLog, title: maintenanceTask.title })
      .from(maintenanceLog)
      .innerJoin(maintenanceTask, eq(maintenanceTask.id, maintenanceLog.taskId))
      .where(and(eq(maintenanceLog.householdId, v.householdId), eq(maintenanceTask.itemId, itemId), isNull(maintenanceTask.deletedAt))),
    v.db.select().from(loan).where(mine(loan)),
  ]);
  const add = (e: ItemLifeEvent) => events.push(Object.fromEntries(Object.entries(e).filter(([, x]) => x != null && x !== "")) as unknown as ItemLifeEvent);
  const photosOf = (pick: (p: (typeof photos)[number]) => boolean) => {
    const ids = photos.filter(pick).slice(0, PHOTOS_EACH).map((p) => p.id);
    return ids.length ? ids : undefined;
  };

  if (it.purchaseDate) add({ on: it.purchaseDate, kind: "bought", costCents: it.purchasePriceCents ?? undefined });
  if (it.installedOn) add({ on: it.installedOn, kind: "installed" });
  if (!it.purchaseDate && !it.installedOn) add({ on: todayFor(v, it.createdAt), kind: "added" });

  // Photos by the day they were taken (their EXIF), else added — a repair's and a done record's show with those.
  const days = new Map<string, string[]>();
  for (const p of photos) {
    if (p.repairId || p.doneId) continue;
    const on = p.takenOn ?? todayFor(v, p.createdAt);
    days.set(on, [...(days.get(on) ?? []), p.id]);
  }
  for (const [on, ids] of days) add({ on, kind: "photos", photoIds: ids.slice(0, PHOTOS_EACH) });

  for (const n of notes) add({ on: n.on, kind: "note", text: n.text, noteId: n.id });
  for (const m of moves) {
    const where = m.summary ? moveOf(m.summary) : null;
    if (where) add({ on: todayFor(v, m.createdAt), kind: "moved", text: where });
  }
  const gone = Boolean(it.disposition);
  for (const w of warranties) {
    if (w.startsOn) add({ on: w.startsOn, kind: "warranty", text: w.provider ?? undefined });
    if (w.endsOn < today) add({ on: w.endsOn, kind: "warranty-ended", text: w.provider ?? undefined });
    else if (!gone) add({ on: w.endsOn, kind: "warranty-ends", upcoming: true, text: w.provider ?? undefined });
  }
  for (const c of claims) {
    add({ on: c.filedOn, kind: "claim", text: c.problem, costCents: c.costCents ?? undefined });
    if (c.resolvedOn) add({ on: c.resolvedOn, kind: "claim-closed", detail: c.status, text: c.resolution ?? undefined });
  }
  for (const r of fixes) add({ on: r.repairedOn, kind: "repair", text: r.work, costCents: r.costCents ?? undefined, repairId: r.id, photoIds: photosOf((p) => p.repairId === r.id) });
  for (const d of done) add({ on: d.log.doneOn, kind: "maintenance", text: d.title, costCents: d.log.costCents ?? undefined, taskId: d.log.taskId, photoIds: photosOf((p) => p.doneId === d.log.id) });
  for (const l of loans) {
    add({ on: l.since, kind: l.direction === "lent" ? "lent" : "borrowed", text: l.person });
    if (l.returnedOn) add({ on: l.returnedOn, kind: l.kept ? "kept" : l.direction === "lent" ? "lent-back" : "borrowed-back", text: l.person });
  }
  if (it.disposition && it.disposedOn) add({ on: it.disposedOn, kind: "gone", detail: it.disposition, text: it.disposedTo ?? undefined, costCents: it.disposalCents ?? undefined });

  if (!gone) {
    if (it.returnBy && it.returnBy >= today) add({ on: it.returnBy, kind: "return-by", upcoming: true });
    const due = tasks.filter((t) => t.dueOn).sort((a, b) => a.dueOn!.localeCompare(b.dueOn!)).slice(0, TASKS_AHEAD);
    for (const t of due) add({ on: t.dueOn!, kind: "maintenance-due", upcoming: true, text: t.title, taskId: t.id });
    const life = await itemLifespan(v, it);
    if (life) {
      const on = `${life.dueYear}${life.since.slice(4)}`;
      if (life.past) add({ on, kind: "worn", detail: String(life.years) });
      else add({ on, kind: "replace", upcoming: true, detail: String(life.years) });
    }
  }

  // Oldest first; on one day, in the order things happen (bought before installed before the rest).
  const ORDER: ItemLifeEvent["kind"][] = ["bought", "added", "installed", "warranty", "photos"];
  const rank = (e: ItemLifeEvent) => (ORDER.includes(e.kind) ? ORDER.indexOf(e.kind) : ORDER.length);
  events.sort((a, b) => Number(Boolean(a.upcoming)) - Number(Boolean(b.upcoming)) || a.on.localeCompare(b.on) || rank(a) - rank(b));
  return { today, events };
}

// ── Dated notes ─────────────────────────────────────────────────────────────

const shown = (n: typeof itemNote.$inferSelect): ItemNote => ({ id: n.id, itemId: n.itemId, on: n.on, text: n.text });
const noteIn = (v: Caller, id: string) => and(eq(itemNote.id, id), eq(itemNote.householdId, v.householdId), isNull(itemNote.deletedAt));

export async function addItemNote(v: Caller, itemId: string, input: ItemNoteInput) {
  const it = await thingOf(v, itemId);
  const [row] = await v.db.insert(itemNote).values({ householdId: v.householdId, itemId, on: input.on, text: input.text, createdBy: v.userId }).returning();
  await logActivity(v, "note.create", row!.id, `Note on ${it.name} (${input.on})`, itemId);
  await itemChanged(v, itemId);
  return shown(row!);
}

export async function updateItemNote(v: Caller, id: string, patch: ItemNotePatch) {
  const [row] = await v.db.update(itemNote).set(patch).where(noteIn(v, id)).returning();
  if (!row) throw notFound("Note");
  await itemChanged(v, row.itemId);
  return shown(row);
}

export async function deleteItemNote(v: Caller, id: string) {
  refuseDelete(v);
  const [row] = await v.db.update(itemNote).set({ deletedAt: new Date() }).where(noteIn(v, id)).returning();
  if (!row) throw notFound("Note");
  await logActivity(v, "note.delete", row.id, `Removed a note (${row.on})`, row.itemId);
  await itemChanged(v, row.itemId);
}
