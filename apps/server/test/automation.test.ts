/**
 * Automation: the events for other apps (lib/webhooks.ts) — moved, restocked, done, lent and back; each person's
 * "Tell me right away" (lib/alerts.ts); and the household's "Do it for us" switches (lib/automations.ts).
 */
import type { AlertSetting, HouseholdSettings, ItemListing, Kit, LoanSummary, TagSummary } from "@ferret/shared";
import { addDays, today } from "@ferret/shared";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { member, pushSubscription } from "../src/db/schema";
import { WebhookError, type WebhookSender } from "../src/ports";
import { FakePush, checkPayload, payloadProblems, setup } from "./helpers";

type Setup = Awaited<ReturnType<typeof setup>>;
type User = Awaited<ReturnType<Setup["user"]>>;
const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;
const send = (u: User, method: string, url: string, data?: object) => u.as(url, { method, ...(data ? { body: JSON.stringify(data) } : {}) });
const get = (u: User, id: string) => json<ItemListing>(u.as(`/api/v1/items/${id}`));
const history = async (u: User, id: string) => (await json<{ data: { summary: string | null }[] }>(u.as(`/api/v1/items/${id}/history`))).data.map((h) => h.summary);

class FakeSender implements WebhookSender {
  posts: { type: string; data: Record<string, any> }[] = [];
  async post(_url: string, raw: string) {
    checkPayload(raw);
    const body = JSON.parse(raw) as { type: string; data: Record<string, any> };
    if (!body.type) throw new WebhookError("no type");
    this.posts.push(body);
    return { status: 200 };
  }
  of(type: string) {
    return this.posts.filter((p) => p.type === type).map((p) => p.data);
  }
}

async function places(u: User) {
  const home = await json<{ id: string }>(send(u, "POST", "/api/v1/properties", { name: "Home" }));
  const garage = await json<{ id: string }>(send(u, "POST", "/api/v1/locations", { name: "Garage", propertyId: home.id }));
  const shelf = await json<{ id: string }>(send(u, "POST", "/api/v1/locations", { name: "Shelf", propertyId: home.id, parentId: garage.id }));
  const kitchen = await json<{ id: string }>(send(u, "POST", "/api/v1/locations", { name: "Kitchen", propertyId: home.id }));
  return { garage: garage.id, shelf: shelf.id, kitchen: kitchen.id };
}

/** Bob joins Ann's household and has a phone that takes push. */
async function bobJoins(s: Setup, ann: User, role = "member") {
  const bob = await s.user("bob");
  const bobId = (await s.db.query.user.findFirst({ where: (u, { eq }) => eq(u.name, "bob") }))!.id;
  await s.db.insert(member).values({ id: crypto.randomUUID(), organizationId: ann.householdId, userId: bobId, role, createdAt: new Date() });
  await s.db.insert(pushSubscription).values({ householdId: ann.householdId, userId: bobId, endpoint: "https://fcm.googleapis.com/fcm/send/bob", p256dh: "BKey", auth: "secret" });
  const inAnns = (url: string, init: RequestInit = {}) => bob.as(url, { ...init, headers: { "X-Household-Id": ann.householdId, ...(init.headers ?? {}) } });
  return { ...bob, as: inAnns, id: bobId };
}

// Every delivery matches what the API document says (lib/webhook-payloads.ts).
afterEach(() => expect(payloadProblems.splice(0)).toEqual([]));

describe("events for other apps", () => {
  it("sends moved, restocked, done, lent and back — with where it was, and never notes", async () => {
    const sender = new FakeSender();
    const s = await setup({ webhooks: sender });
    const ann = await s.user("ann");
    const p = await places(ann);
    const events = ["item.moved", "stock.restocked", "task.done", "loan.started", "loan.returned"];
    expect((await send(ann, "POST", "/api/v1/webhooks", { name: "n8n", url: "https://hooks.example.com/x", events })).status).toBe(201);

    const box = await ann.addItem({ name: "Red box", isContainer: true, locationId: p.kitchen });
    const filter = await ann.addItem({ name: "Furnace filter", quantity: 2, minQuantity: 1, locationId: p.garage, notes: "the 16x25 kind" });
    await send(ann, "PATCH", `/api/v1/items/${filter.id}`, { locationId: null, containerItemId: box.id });
    await send(ann, "PATCH", `/api/v1/items/${filter.id}`, { valueCents: 1200 }); // not a move
    await send(ann, "POST", `/api/v1/items/${filter.id}/stock`, { delta: -1 }); // 2 → 1: low
    await send(ann, "POST", `/api/v1/items/${filter.id}/stock`, { delta: 3 }); // 1 → 4: off the list
    await send(ann, "POST", `/api/v1/items/${filter.id}/stock`, { delta: 1 }); // 4 → 5: wasn't on it
    const task = await json<{ id: string }>(send(ann, "POST", "/api/v1/maintenance", { title: "Change the filter", itemId: filter.id, dueOn: today(), intervalCount: 3, intervalUnit: "month" }));
    await send(ann, "POST", `/api/v1/maintenance/${task.id}/done`, { note: "dusty" });
    const ladder = await ann.addItem({ name: "Ladder" });
    const loan = await json<LoanSummary>(send(ann, "POST", `/api/v1/items/${ladder.id}/loans`, { direction: "lent", person: "Pat", email: "pat@example.com", note: "careful" }));
    await send(ann, "POST", `/api/v1/loans/${loan.id}/returned`, {});
    await s.jobs.drain();

    expect(sender.posts.map((x) => x.type)).toEqual(["item.moved", "stock.restocked", "task.done", "loan.started", "loan.returned"]);
    expect(sender.of("item.moved")[0]).toMatchObject({
      item: { id: filter.id, location: { id: p.kitchen }, containerItemId: box.id, container: { id: box.id, name: "Red box" } },
      from: { location: { id: p.garage, path: expect.stringContaining("Garage") }, container: null },
    });
    expect(sender.of("stock.restocked")[0]).toMatchObject({ item: { id: filter.id }, quantity: 4, minQuantity: 1 });
    expect(sender.of("task.done")[0]).toMatchObject({ task: { id: task.id, title: "Change the filter", item: { id: filter.id, name: "Furnace filter" }, nextDueOn: expect.any(String) } });
    expect(sender.of("loan.started")[0]).toMatchObject({ loan: { id: loan.id, direction: "lent", person: "Pat", item: { id: ladder.id, name: "Ladder" } } });
    expect(sender.of("loan.returned")[0]!.loan.returnedOn).toBeTruthy();
    const all = JSON.stringify(sender.posts);
    for (const secret of ["16x25", "dusty", "careful", "pat@example.com"]) expect(all).not.toContain(secret);
  });
});

describe("tell me right away", () => {
  it("tells the people who asked, in their place or tag — never whoever did it", async () => {
    const push = new FakePush();
    const s = await setup({ push });
    const ann = await s.user("ann");
    const bob = await bobJoins(s, ann);
    const p = await places(ann);

    // Nothing asked for: nothing sent.
    const empty = await json<AlertSetting>(bob.as("/api/v1/me/alerts"));
    expect(empty).toEqual({ events: [], locationId: null, tagId: null, devices: 1, channels: 0 });

    const set = await json<AlertSetting>(send(bob, "PUT", "/api/v1/me/alerts", { events: ["item.created", "item.moved", "stock.low"], locationId: p.garage }));
    expect(set).toMatchObject({ events: ["item.created", "item.moved", "stock.low"], locationId: p.garage });

    await ann.addItem({ name: "Mixer", locationId: p.kitchen }); // not in the garage
    const saw = await ann.addItem({ name: "Saw", locationId: p.shelf }); // inside the garage
    await send(ann, "PATCH", `/api/v1/items/${saw.id}`, { locationId: p.kitchen }); // out of the garage: still about it
    const salt = await ann.addItem({ name: "Salt", quantity: 1, minQuantity: 1, locationId: p.kitchen });
    await send(ann, "POST", `/api/v1/items/${salt.id}/stock`, { delta: -1 }); // run out, but in the kitchen
    await s.jobs.drain();
    expect(push.sent.map((m) => m.title)).toEqual(["ann added Saw", "ann moved Saw"]);
    expect(push.sent[1]).toMatchObject({ body: expect.stringMatching(/^From .*Shelf to .*Kitchen$/), url: expect.stringContaining(`/#/items/${saw.id}`) });

    // Bob's own changes: never to Bob.
    push.sent = [];
    expect((await send(bob, "POST", "/api/v1/items", { name: "Rake", locationId: p.garage })).status).toBe(201);
    await s.jobs.drain();
    expect(push.sent).toEqual([]);

    // Anywhere, by tag.
    const tagged = await ann.addItem({ name: "Tent", tags: ["Camping"] });
    const camping = (await json<{ data: TagSummary[] }>(ann.as("/api/v1/tags"))).data.find((t) => t.name === "Camping")!;
    await send(bob, "PUT", "/api/v1/me/alerts", { events: ["item.gone"], locationId: null, tagId: camping.id });
    await send(ann, "PATCH", `/api/v1/items/${saw.id}`, { disposition: "sold" });
    await send(ann, "PATCH", `/api/v1/items/${tagged.id}`, { disposition: "lost" });
    await s.jobs.drain();
    expect(push.sent).toEqual([expect.objectContaining({ title: "ann moved Tent to Past things", body: "Lost." })]);

    // Another household's place or tag can't be chosen.
    const cal = await s.user("cal");
    const calPlaces = await places(cal);
    expect((await send(bob, "PUT", "/api/v1/me/alerts", { events: ["item.created"], locationId: calPlaces.garage })).status).toBe(404);
  });

  it("sends kits, loans and done tasks in the reader's words, and stops when they leave", async () => {
    const push = new FakePush();
    const s = await setup({ push });
    const ann = await s.user("ann");
    const bob = await bobJoins(s, ann, "viewer"); // viewers can hear too
    await send(bob, "PUT", "/api/v1/me/alerts", { events: ["loan.started", "loan.returned", "task.done", "kit.packed"] });

    const ladder = await ann.addItem({ name: "Ladder" });
    const loan = await json<LoanSummary>(send(ann, "POST", `/api/v1/items/${ladder.id}/loans`, { direction: "lent", person: "Pat", dueOn: addDays(today(), 7) }));
    await send(ann, "POST", `/api/v1/loans/${loan.id}/returned`, {});
    const task = await json<{ id: string }>(send(ann, "POST", "/api/v1/maintenance", { title: "Test the smoke alarms" }));
    await send(ann, "POST", `/api/v1/maintenance/${task.id}/done`, {});
    const tent = await ann.addItem({ name: "Tent", tags: ["Camping"] });
    const camping = (await json<{ data: TagSummary[] }>(ann.as("/api/v1/tags"))).data.find((t) => t.name === "Camping")!;
    await send(ann, "PATCH", `/api/v1/tags/${camping.id}`, { kit: true });
    await json<Kit>(send(ann, "POST", `/api/v1/kits/${camping.id}/pack`, { itemIds: [tent.id] }));
    await s.jobs.drain();
    expect(push.sent.map((m) => m.title)).toEqual(["Lent Ladder to Pat", "Ladder is back from Pat", "ann did: Test the smoke alarms", "ann packed Camping"]);
    expect(push.sent[0]!.body).toMatch(/^Due back /);
    expect(push.sent[3]!.body).toBe("1 thing");

    // Bob leaves: nothing more.
    push.sent = [];
    await s.db.delete(member).where(eq(member.userId, bob.id));
    await send(ann, "POST", `/api/v1/maintenance/${task.id}/done`, {});
    await s.jobs.drain();
    expect(push.sent).toEqual([]);
  });
});

describe("do it for us", () => {
  const settings = (u: User) => json<HouseholdSettings>(u.as("/api/v1/household/settings"));
  const turnOn = (u: User, automations: object) => send(u, "PUT", "/api/v1/household/settings", { automations });

  it("is all off until an owner or admin turns it on", async () => {
    const s = await setup();
    const ann = await s.user("ann");
    expect((await settings(ann)).automations).toEqual({ moveIsSeen: false, lendWeeks: null, goneEndsOpen: false, restockIsPurchase: false });
    const bob = await bobJoins(s, ann);
    expect((await turnOn(bob, { moveIsSeen: true })).status).toBe(403);
    expect((await json<HouseholdSettings>(turnOn(ann, { moveIsSeen: true, lendWeeks: 3 }))).automations).toEqual({ moveIsSeen: true, lendWeeks: 3, goneEndsOpen: false, restockIsPurchase: false });
    // Only what's sent changes.
    expect((await json<HouseholdSettings>(turnOn(ann, { lendWeeks: null }))).automations).toMatchObject({ moveIsSeen: true, lendWeeks: null });
    expect((await turnOn(ann, { lendWeeks: 0 })).status).toBe(422);
  });

  it("moving is seeing it — not for things carried along in a box", async () => {
    const s = await setup();
    const ann = await s.user("ann");
    const p = await places(ann);
    const drill = await ann.addItem({ name: "Drill", locationId: p.garage });
    const box = await ann.addItem({ name: "Box", isContainer: true, locationId: p.garage });
    const bit = await ann.addItem({ name: "Bit", containerItemId: box.id });
    await send(ann, "PATCH", `/api/v1/items/${drill.id}`, { locationId: p.kitchen });
    expect((await get(ann, drill.id)).lastSeen).toBeNull(); // off

    await turnOn(ann, { moveIsSeen: true });
    await send(ann, "PATCH", `/api/v1/items/${drill.id}`, { locationId: p.garage });
    await send(ann, "PATCH", `/api/v1/items/${box.id}`, { locationId: p.kitchen });
    expect((await get(ann, drill.id)).lastSeen).toMatchObject({ kind: "confirmed", how: "moved", by: "ann" });
    expect((await get(ann, box.id)).lastSeen).toMatchObject({ how: "moved" });
    expect((await get(ann, bit.id)).lastSeen).toBeNull();
    await send(ann, "PATCH", `/api/v1/items/${drill.id}`, { valueCents: 100 }); // not a move: still the move's sighting
    expect((await get(ann, drill.id)).lastSeen).toMatchObject({ how: "moved" });
  });

  it("lending with no due date makes it due in the household's weeks — unless 'none' was said", async () => {
    const s = await setup();
    const ann = await s.user("ann");
    await turnOn(ann, { lendWeeks: 2 });
    const lend = async (name: string, extra: object) => {
      const thing = await ann.addItem({ name });
      return json<LoanSummary>(send(ann, "POST", `/api/v1/items/${thing.id}/loans`, { direction: "lent", person: "Pat", since: "2026-06-01", ...extra }));
    };
    expect((await lend("Ladder", {})).dueOn).toBe("2026-06-15");
    expect((await lend("Saw", { dueOn: null })).dueOn).toBeNull();
    expect((await lend("Drill", { dueOn: "2026-06-03" })).dueOn).toBe("2026-06-03");
    expect((await lend("Tent", { direction: "borrowed" })).dueOn).toBeNull(); // whose it is decides
  });

  it("gone ends its open loan and takes it out of its kits", async () => {
    const s = await setup();
    const ann = await s.user("ann");
    const tent = await ann.addItem({ name: "Tent", tags: ["Camping", "Big"] });
    const camping = (await json<{ data: TagSummary[] }>(ann.as("/api/v1/tags"))).data.find((t) => t.name === "Camping")!;
    await send(ann, "PATCH", `/api/v1/tags/${camping.id}`, { kit: true });
    await send(ann, "POST", `/api/v1/kits/${camping.id}/pack`, { itemIds: [tent.id] });
    await send(ann, "POST", `/api/v1/items/${tent.id}/loans`, { direction: "lent", person: "Pat" });

    // Off: they stay.
    const lamp = await ann.addItem({ name: "Lamp" });
    await send(ann, "POST", `/api/v1/items/${lamp.id}/loans`, { direction: "lent", person: "Sam" });
    await send(ann, "PATCH", `/api/v1/items/${lamp.id}`, { disposition: "lost" });
    expect((await json<{ data: LoanSummary[] }>(ann.as("/api/v1/loans"))).data.map((l) => l.itemName).sort()).toEqual(["Lamp", "Tent"]);

    await turnOn(ann, { goneEndsOpen: true });
    await send(ann, "PATCH", `/api/v1/items/${tent.id}`, { disposition: "sold", disposedTo: "Pat" });
    expect((await json<{ data: LoanSummary[] }>(ann.as("/api/v1/loans"))).data.map((l) => l.itemName)).toEqual(["Lamp"]);
    const back = await send(ann, "PATCH", `/api/v1/items/${tent.id}`, { disposition: null });
    expect(back.status).toBe(200);
    const restored = await get(ann, tent.id);
    expect(restored.tags).toEqual(["Big"]);
    expect(restored.away).toBeNull();
    expect((await history(ann, tent.id)).some((h) => h?.startsWith("Took Tent out of Camping"))).toBe(true);
  });

  it("restocking a consumable off the shopping list is buying it — not a counted set", async () => {
    const s = await setup();
    const ann = await s.user("ann");
    await turnOn(ann, { restockIsPurchase: true });
    const filters = await ann.addItem({ name: "Filters", quantity: 1, minQuantity: 1, purchaseDate: "2025-01-10" });
    const chairs = await ann.addItem({ name: "Chairs", quantity: 0, purchaseDate: "2019-05-01" });
    await send(ann, "POST", `/api/v1/items/${filters.id}/stock`, { delta: 6 }); // 1 → 7: off the list
    await send(ann, "POST", `/api/v1/items/${chairs.id}/stock`, { delta: 4 }); // no "keep at least"
    const day = today();
    expect((await get(ann, filters.id)).purchaseDate).toBe(day);
    expect((await get(ann, chairs.id)).purchaseDate).toBe("2019-05-01");
    expect((await history(ann, filters.id))[0]).toBe(`Bought Filters again: bought on ${day}`);
    // Topping up something that wasn't on the list isn't a purchase.
    await send(ann, "PATCH", `/api/v1/items/${filters.id}`, { purchaseDate: "2025-01-10" });
    await send(ann, "POST", `/api/v1/items/${filters.id}/stock`, { delta: 1 });
    expect((await get(ann, filters.id)).purchaseDate).toBe("2025-01-10");
  });
});
