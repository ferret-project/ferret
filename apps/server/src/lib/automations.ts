/**
 * "Do it for us" (Settings → Household): small things Ferret does by itself after a change, each off until the
 * household's owner or an admin switches it on. Not a rule builder — each is one fixed, explainable step, written into
 * the history like a person's change (so it can be seen and put back), and never anything a model decided:
 *
 * - `moveIsSeen`: moving a thing (its place or box, by a person — not an import or Ferret's own work) counts as seeing
 *   it — a "moved" sighting (lib/sightings.ts). Things carried along inside a moved box aren't counted.
 * - `lendWeeks`: lending something without saying when it's due back makes it due that many weeks later. Only when no
 *   due date was given at all — an explicit "none" (null) stays none.
 * - `goneEndsOpen`: marking a thing gone (sold, lost…) ends its open loan (it isn't coming back as ours) and takes it
 *   out of its kits (the kit tag, and "packed" with one).
 * - `restockIsPurchase`: restocking something with a "keep at least" that was on the shopping list sets its purchase
 *   date to that day. Only things with a "keep at least" — consumables — so a counted set of chairs keeps the day it
 *   was bought (lifespans and the insurance report read it).
 *
 * Wider automation (another app reacting to Ferret) is webhooks' job (lib/webhooks.ts); a person hearing about a
 * change is alerts' (lib/alerts.ts).
 */
import type { HouseholdAutomations } from "@ferret/shared";
import { addDays } from "@ferret/shared/utils";
import { and, eq, isNull } from "drizzle-orm";
import { householdSetting, item, itemTag, loan, tag } from "../db/schema";
import type { Db } from "../ports";
import { type Caller, logActivity } from "./inventory";
import { recordSighting } from "./sightings";
import { todayFor } from "./household-time";
import { inList } from "./sql";

const OFF: HouseholdAutomations = { moveIsSeen: false, lendWeeks: null, goneEndsOpen: false, restockIsPurchase: false };

export async function householdAutomations(db: Db, householdId: string): Promise<HouseholdAutomations> {
  const [row] = await db.select({ automations: householdSetting.automations }).from(householdSetting).where(eq(householdSetting.householdId, householdId));
  const a = row?.automations ?? {};
  return {
    moveIsSeen: a.moveIsSeen === true,
    lendWeeks: typeof a.lendWeeks === "number" && a.lendWeeks >= 1 ? Math.min(52, Math.round(a.lendWeeks)) : null,
    goneEndsOpen: a.goneEndsOpen === true,
    restockIsPurchase: a.restockIsPurchase === true,
  };
}

/** Only the switches sent change. */
export async function setHouseholdAutomations(db: Db, householdId: string, input: Partial<HouseholdAutomations>) {
  const next = { ...(await householdAutomations(db, householdId)) };
  for (const k of Object.keys(OFF) as (keyof HouseholdAutomations)[]) {
    if (input[k] !== undefined) (next as Record<string, unknown>)[k] = input[k];
  }
  await db
    .insert(householdSetting)
    .values({ householdId, automations: next })
    .onConflictDoUpdate({ target: householdSetting.householdId, set: { automations: next, updatedAt: new Date() } });
  return next;
}

/** A thing a person moved: seen, if the household counts a move as seeing it. */
export async function afterMove(v: Caller, itemId: string) {
  if (v.via === "ferret" || !v.userId) return;
  if (!(await householdAutomations(v.db, v.householdId)).moveIsSeen) return;
  await recordSighting(v, itemId, "confirmed", "moved");
}

/** The due date a new loan gets when none was given: `since` plus the household's weeks, or undefined (none). */
export async function defaultDueOn(v: Caller, direction: "lent" | "borrowed", since: string) {
  if (direction !== "lent") return undefined;
  const weeks = (await householdAutomations(v.db, v.householdId)).lendWeeks;
  return weeks ? addDays(since, weeks * 7) : undefined;
}

/** A thing just marked gone: its open loan ends, and it leaves its kits — if the household asked for that. */
export async function afterGone(v: Caller, itemId: string, name: string, words: string) {
  if (!(await householdAutomations(v.db, v.householdId)).goneEndsOpen) return { loansEnded: 0, kitsLeft: 0 };
  const day = todayFor(v);
  const open = await v.db
    .update(loan)
    .set({ returnedOn: day, tokenHash: null, tokenSealed: null })
    .where(and(eq(loan.householdId, v.householdId), eq(loan.itemId, itemId), isNull(loan.returnedOn)))
    .returning({ id: loan.id, person: loan.person });
  for (const l of open) await logActivity(v, "loan.return", l.id, `Ended the loan of ${name} to ${l.person}: ${words}`, itemId);
  const kits = await v.db
    .select({ id: tag.id, name: tag.name })
    .from(itemTag)
    .innerJoin(tag, and(eq(tag.id, itemTag.tagId), eq(tag.kit, true)))
    .where(and(eq(itemTag.itemId, itemId), eq(tag.householdId, v.householdId)));
  if (kits.length) {
    await v.db.delete(itemTag).where(and(eq(itemTag.itemId, itemId), inList(itemTag.tagId, kits.map((k) => k.id))));
    await logActivity(v, "item.update", itemId, `Took ${name} out of ${kits.map((k) => k.name).join(", ")}: ${words}`, itemId);
  }
  await v.db.update(item).set({ awaySince: null, awayNote: null, awayKitId: null }).where(and(eq(item.id, itemId), eq(item.householdId, v.householdId)));
  return { loansEnded: open.length, kitsLeft: kits.length };
}

/** Restocked off the shopping list: bought today, for a thing with a "keep at least" — if the household asked. */
export async function afterRestock(v: Caller, itemId: string, hasMinimum: boolean) {
  if (!hasMinimum || !(await householdAutomations(v.db, v.householdId)).restockIsPurchase) return;
  const day = todayFor(v);
  const [row] = await v.db
    .update(item)
    .set({ purchaseDate: day, updatedAt: new Date() })
    .where(and(eq(item.id, itemId), eq(item.householdId, v.householdId)))
    .returning({ name: item.name });
  if (row) await logActivity(v, "item.update", itemId, `Bought ${row.name} again: bought on ${day}`, itemId);
}
