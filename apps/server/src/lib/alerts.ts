/**
 * "Tell me right away" (Settings → Notifications): each person picks events from ALERT_EVENTS and hears about them as
 * they happen — by push on their devices and their own channels (Apprise), never email — maybe only about one place
 * (and everything inside it) or one tag. Per person and household (`person_setting.alerts`).
 *
 * The same events webhooks carry (lib/webhooks.ts `emitEvent` queues both), so what's sent is what a webhook would
 * know: ids, names and plain details, never notes. Nobody is told about what they did themselves. Sent by a job
 * (ALERT_JOB): an outside call never slows the change that caused it. Due dates and endings stay in the daily reminder;
 * a recall is the one "found" event here (from the hourly check, like webhooks').
 */
import { ALERT_EVENTS, type AlertEvent, type AlertSetting, type AlertSettingInput, alertSettingInput } from "@ferret/shared";
import { and, eq, isNotNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { item, itemTag, location, notificationChannel, personSetting, pushSubscription, tag, user } from "../db/schema";
import type { Deps, JobHandler } from "../ports";
import { membership } from "./context";
import type { FileStore } from "./files";
import type { Caller } from "./inventory";
import { type Tr, trFor } from "./language";
import { notifyPerson } from "./notifications";
import { inList } from "./sql";

export const ALERT_JOB = "alert.send";

export const isAlertEvent = (type: string): type is AlertEvent => (ALERT_EVENTS as readonly string[]).includes(type);

type Stored = NonNullable<(typeof personSetting.$inferSelect)["alerts"]>;

const clean = (raw: Stored | null | undefined): Stored => ({
  events: (raw?.events ?? []).filter(isAlertEvent),
  locationId: raw?.locationId ?? null,
  tagId: raw?.tagId ?? null,
});

export async function getAlerts(v: Caller): Promise<AlertSetting> {
  const [row] = await v.db.select({ alerts: personSetting.alerts }).from(personSetting).where(and(eq(personSetting.householdId, v.householdId), eq(personSetting.userId, v.userId)));
  const [devices, channels] = await Promise.all([
    v.db.select({ id: pushSubscription.id }).from(pushSubscription).where(eq(pushSubscription.userId, v.userId)),
    v.db.select({ id: notificationChannel.id }).from(notificationChannel).where(eq(notificationChannel.userId, v.userId)),
  ]);
  return { ...clean(row?.alerts), devices: devices.length, channels: channels.length };
}

export async function setAlerts(v: Caller, raw: AlertSettingInput) {
  const input = alertSettingInput.parse(raw);
  // The place and tag must be this household's.
  if (input.locationId) {
    const [place] = await v.db.select({ id: location.id }).from(location).where(and(eq(location.id, input.locationId), eq(location.householdId, v.householdId)));
    if (!place) throw new HTTPException(404, { message: "Place not found" });
  }
  if (input.tagId) {
    const [t] = await v.db.select({ id: tag.id }).from(tag).where(and(eq(tag.id, input.tagId), eq(tag.householdId, v.householdId)));
    if (!t) throw new HTTPException(404, { message: "Tag not found" });
  }
  const alerts: Stored = { events: [...new Set(input.events)], locationId: input.locationId, tagId: input.tagId };
  await v.db
    .insert(personSetting)
    .values({ householdId: v.householdId, userId: v.userId, alerts })
    .onConflictDoUpdate({ target: [personSetting.householdId, personSetting.userId], set: { alerts } });
  return getAlerts(v);
}

/** Who in the household wants this event — everyone who asked for it but whoever caused it. */
export async function alertListeners(v: Pick<Caller, "db" | "householdId">, type: AlertEvent, actorId: string | undefined) {
  const rows = await v.db
    .select({ userId: personSetting.userId, alerts: personSetting.alerts })
    .from(personSetting)
    .where(and(eq(personSetting.householdId, v.householdId), isNotNull(personSetting.alerts)));
  return rows.filter((r) => r.userId !== actorId && clean(r.alerts).events.includes(type)).map((r) => r.userId);
}

/** Households where someone wants to hear about a recall (the hourly check runs for them too). */
export async function householdsWantingRecalls(db: Deps["db"]) {
  const rows = await db.select({ householdId: personSetting.householdId, alerts: personSetting.alerts }).from(personSetting).where(isNotNull(personSetting.alerts));
  return [...new Set(rows.filter((r) => clean(r.alerts).events.includes("recall.found")).map((r) => r.householdId))];
}

// ── What an event is about ───────────────────────────────────────────────────

/** The things (and places) an event's data names: `item`, `items`, `itemId`, and any `location`. */
export function aboutOf(data: unknown) {
  const itemIds = new Set<string>();
  const placeIds = new Set<string>();
  const walk = (x: unknown, key?: string) => {
    if (Array.isArray(x)) {
      for (const e of x) walk(e, key === "items" ? "item" : key);
      return;
    }
    if (!x || typeof x !== "object") return;
    const o = x as Record<string, unknown>;
    if (key === "item" && typeof o.id === "string") itemIds.add(o.id);
    if (key === "location" && typeof o.id === "string") placeIds.add(o.id);
    if (typeof o.itemId === "string") itemIds.add(o.itemId);
    for (const [k, val] of Object.entries(o)) walk(val, k);
  };
  walk(data);
  return { itemIds: [...itemIds], placeIds: [...placeIds] };
}

/** Whether an event passes a person's place and tag. No narrowing: everything does. */
async function matches(db: Deps["db"], householdId: string, a: Stored, about: ReturnType<typeof aboutOf>) {
  if (!a.locationId && !a.tagId) return true;
  if (!about.itemIds.length) return false;
  if (a.tagId) {
    const tagged = await db
      .select({ itemId: itemTag.itemId })
      .from(itemTag)
      .where(and(eq(itemTag.tagId, a.tagId), inList(itemTag.itemId, about.itemIds)))
      .limit(1);
    if (!tagged.length) return false;
  }
  if (a.locationId) {
    const places = await db.select({ id: location.id, parentId: location.parentId }).from(location).where(eq(location.householdId, householdId));
    const inside = new Set([a.locationId]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const p of places) if (p.parentId && inside.has(p.parentId) && !inside.has(p.id)) (inside.add(p.id), (grew = true));
    }
    const rows = await db.select({ locationId: item.locationId }).from(item).where(and(eq(item.householdId, householdId), inList(item.id, about.itemIds)));
    const where = [...rows.map((r) => r.locationId), ...about.placeIds];
    if (!where.some((id) => id && inside.has(id))) return false;
  }
  return true;
}

// ── The words ────────────────────────────────────────────────────────────────

type Named = { id?: string; name?: string | null; path?: string | null; url?: string | null };
type Data = Record<string, Record<string, unknown> & Named> & { items?: Named[] };

const goneWords = (tr: Tr, how: string | null | undefined) =>
  ({
    sold: tr("Sold."),
    given: tr("Given away."),
    donated: tr("Donated."),
    discarded: tr("Thrown out."),
    lost: tr("Lost."),
    stolen: tr("Stolen."),
    returned: tr("Given back to its owner."),
  })[how ?? ""] ?? "";

function placeText(tr: Tr, at: { location?: Named | null; container?: Named | null } | null | undefined) {
  if (at?.container?.name) return tr("in {box}", { box: at.container.name });
  return at?.location?.path ?? tr("no place");
}

/** The message for one event, in the reader's language, or null if there's nothing to say. `who`: whoever did it. */
export function alertMessage(type: AlertEvent, data: Data, who: string | null, tr: Tr): { title: string; body: string; path: string } | null {
  const thing = data.item as (Named & { location?: Named | null; container?: Named | null }) | undefined;
  const name = thing?.name ?? "";
  const itemPath = thing?.id ? `/#/items/${encodeURIComponent(thing.id)}` : "/#/";
  switch (type) {
    case "stock.low": {
      const out = Boolean(data.out);
      return {
        title: out ? tr("{name} has run out", { name }) : tr("{name} is running low", { name }),
        body: out ? tr("It's on the shopping list.") : tr("{count} left — it's on the shopping list.", { count: data.quantity }),
        path: "/#/shopping",
      };
    }
    case "stock.restocked":
      return { title: tr("{name} is stocked up again", { name }), body: tr("Now {count}.", { count: data.quantity }), path: itemPath };
    case "recall.found": {
      const r = data.recall as Named & { title?: string; detail?: string; item?: Named };
      return { title: tr("Possible recall: {name}", { name: r?.item?.name ?? r?.title ?? "" }), body: r?.detail ?? r?.title ?? "", path: r?.item?.id ? `/#/items/${encodeURIComponent(r.item.id)}` : "/#/" };
    }
    case "item.created":
      return { title: who ? tr("{person} added {name}", { person: who, name }) : tr("{name} was added", { name }), body: placeText(tr, thing), path: itemPath };
    case "item.moved": {
      const from = placeText(tr, data.from as { location?: Named | null; container?: Named | null });
      const to = placeText(tr, thing);
      return { title: who ? tr("{person} moved {name}", { person: who, name }) : tr("{name} was moved", { name }), body: tr("From {from} to {to}", { from, to }), path: itemPath };
    }
    case "item.gone":
      return {
        title: who ? tr("{person} moved {name} to Past things", { person: who, name }) : tr("{name} went to Past things", { name }),
        body: goneWords(tr, (thing as { disposition?: string } | undefined)?.disposition),
        path: itemPath,
      };
    case "loan.started":
    case "loan.returned": {
      const l = data.loan as { direction?: string; person?: string; dueOn?: string | null; kept?: boolean; item?: Named };
      const n = l?.item?.name ?? "";
      const person = l?.person ?? "";
      const path = "/#/loans";
      if (type === "loan.started") {
        const title = l?.direction === "borrowed" ? tr("Borrowed {name} from {person}", { name: n, person }) : tr("Lent {name} to {person}", { name: n, person });
        return { title, body: l?.dueOn ? tr("Due back {date}.", { date: tr.date(l.dueOn) }) : who ? tr("By {person}.", { person: who }) : "", path };
      }
      if (l?.kept) return { title: tr("{name} is ours now", { name: n }), body: tr("It came from {person}.", { person }), path };
      const title = l?.direction === "borrowed" ? tr("{name} went back to {person}", { name: n, person }) : tr("{name} is back from {person}", { name: n, person });
      return { title, body: who ? tr("Marked by {person}.", { person: who }) : "", path };
    }
    case "task.done": {
      const task = data.task as { title?: string; item?: Named | null; nextDueOn?: string | null };
      const title = who ? tr("{person} did: {task}", { person: who, task: task?.title ?? "" }) : tr("Done: {task}", { task: task?.title ?? "" });
      const next = task?.nextDueOn ? tr("Next due {date}.", { date: tr.date(task.nextDueOn) }) : "";
      return { title, body: [task?.item?.name, next].filter(Boolean).join(" — "), path: "/#/maintenance" };
    }
    case "kit.packed":
    case "kit.unpacked": {
      const kit = (data.kit as Named | undefined)?.name ?? "";
      const count = data.items?.length ?? 0;
      const title =
        type === "kit.packed"
          ? who ? tr("{person} packed {kit}", { person: who, kit }) : tr("{kit} was packed", { kit })
          : who ? tr("{person} unpacked {kit}", { person: who, kit }) : tr("{kit} was unpacked", { kit });
      return { title, body: tr("{count, plural, one {# thing} other {# things}}", { count }), path: (data.kit as Named | undefined)?.id ? `/#/kits/${encodeURIComponent((data.kit as Named).id!)}` : "/#/kits" };
    }
  }
}

// ── Sending ──────────────────────────────────────────────────────────────────

export interface AlertPayload {
  householdId: string;
  type: AlertEvent;
  eventId: string;
  actorId: string | null;
  people: string[];
  data: Data;
}

/** The job: each person who asked (still in the household, the event passing their place and tag) hears once. */
export function sendAlertsJob(deps: Deps & { files: FileStore; appUrl: string }): JobHandler {
  return async (payload) => {
    const p = payload as AlertPayload;
    if (!isAlertEvent(p.type) || !p.people?.length) return;
    const about = aboutOf(p.data);
    const [actor] = p.actorId ? await deps.db.select({ name: user.name }).from(user).where(eq(user.id, p.actorId)) : [];
    const rows = await deps.db
      .select({ userId: personSetting.userId, alerts: personSetting.alerts })
      .from(personSetting)
      .where(and(eq(personSetting.householdId, p.householdId), inList(personSetting.userId, p.people)));
    for (const r of rows) {
      const a = clean(r.alerts);
      if (!a.events.includes(p.type) || r.userId === p.actorId) continue;
      if (!(await membership(deps.db, p.householdId, r.userId))) continue;
      if (!(await matches(deps.db, p.householdId, a, about))) continue;
      const tr = await trFor(deps, r.userId);
      const message = alertMessage(p.type, p.data, actor?.name?.trim() || null, tr);
      if (!message) continue;
      await notifyPerson(deps, r.userId, { title: message.title, body: message.body, url: `${deps.appUrl}${message.path}`, tag: `ferret-alert-${p.eventId}` }, { tr });
    }
  };
}
