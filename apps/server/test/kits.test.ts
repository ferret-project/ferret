/** Kits (a tag used as one — lib/kits.ts) and away from its place (lib/away.ts). */
import type { ItemListing, Kit, KitSummary, ShoppingList, TagSummary } from "@ferret/shared";
import { describe, expect, it } from "vitest";
import { member } from "../src/db/schema";
import { setup } from "./helpers";

type User = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["user"]>>;
const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;
const send = (u: User, method: string, url: string, data?: object) => u.as(url, { method, ...(data ? { body: JSON.stringify(data) } : {}) });
const get = (u: User, id: string) => json<ItemListing>(u.as(`/api/v1/items/${id}`));
const history = async (u: User, id: string) => (await json<{ data: { summary: string | null }[] }>(u.as(`/api/v1/items/${id}/history`))).data.map((h) => h.summary);

async function campingKit(u: User) {
  const home = await json<{ id: string }>(send(u, "POST", "/api/v1/properties", { name: "Home" }));
  const garage = await json<{ id: string }>(send(u, "POST", "/api/v1/locations", { name: "Garage", propertyId: home.id }));
  const closet = await json<{ id: string }>(send(u, "POST", "/api/v1/locations", { name: "Closet", propertyId: home.id }));
  const bin = await u.addItem({ name: "Camping bin", isContainer: true, locationId: garage.id, tags: ["Camping"] });
  const stove = await u.addItem({ name: "Stove", containerItemId: bin.id });
  const tent = await u.addItem({ name: "Tent", locationId: garage.id, tags: ["camping"] });
  const bags = await u.addItem({ name: "Sleeping bags", quantity: 3, locationId: closet.id, tags: ["Camping"] });
  const tag = (await json<{ data: TagSummary[] }>(u.as("/api/v1/tags"))).data.find((t) => t.name === "Camping")!;
  return { bin, stove, tent, bags, tag, garage: garage.id };
}

describe("kits", () => {
  it("a tag becomes a kit; packing marks its things away (a box with its contents), unpacking puts them back", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const { bin, stove, tent, bags, tag } = await campingKit(ann);
    expect(tag.kit).toBe(false);
    expect((await ann.as(`/api/v1/kits/${tag.id}`)).status).toBe(404);

    const made = await json<{ kit: boolean }>(send(ann, "PATCH", `/api/v1/tags/${tag.id}`, { kit: true }));
    expect(made.kit).toBe(true);
    expect((await json<{ data: KitSummary[] }>(ann.as("/api/v1/kits"))).data).toEqual([
      { id: tag.id, name: "Camping", things: 3, packed: 0, toGet: 0, checkedAt: null },
    ]);

    // Pack two of them, with a note.
    let kit = await json<Kit>(send(ann, "POST", `/api/v1/kits/${tag.id}/pack`, { itemIds: [bin.id, tent.id], note: "Yellowstone" }));
    expect(kit.packed).toBe(2);
    expect(kit.packedNote).toBe("Yellowstone");
    expect(kit.items.map((i) => [i.name, i.packed])).toEqual([["Camping bin", true], ["Sleeping bags", false], ["Tent", true]]);
    const packedTent = await get(ann, tent.id);
    expect(packedTent.away).toMatchObject({ note: "Yellowstone", kit: { id: tag.id, name: "Camping" } });
    expect(packedTent.place).toBe("Home › Garage"); // still where it belongs
    // The stove went with its box.
    expect((await get(ann, stove.id)).away?.kit?.name).toBe("Camping");
    expect(await history(ann, tent.id)).toContain("Packed for Camping (Yellowstone): Tent");

    // Pack the rest.
    kit = await json<Kit>(send(ann, "POST", `/api/v1/kits/${tag.id}/pack`, {}));
    expect(kit.packed).toBe(3);
    expect((await get(ann, bags.id)).away).toMatchObject({ note: null });

    // Unpack one, then everything (the stove comes back with its box).
    kit = await json<Kit>(send(ann, "POST", `/api/v1/kits/${tag.id}/unpack`, { itemIds: [bags.id] }));
    expect(kit.packed).toBe(2);
    expect((await get(ann, bags.id)).away).toBeNull();
    expect(await history(ann, bags.id)).toContain("Put back Sleeping bags in Home › Closet");
    kit = await json<Kit>(send(ann, "POST", `/api/v1/kits/${tag.id}/unpack`, {}));
    expect(kit.packed).toBe(0);
    expect((await get(ann, stove.id)).away).toBeNull();
  });

  it("a kit can't pack or unpack things outside it", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const { tag } = await campingKit(ann);
    await send(ann, "PATCH", `/api/v1/tags/${tag.id}`, { kit: true });
    const tv = await ann.addItem({ name: "TV" });
    expect((await send(ann, "POST", `/api/v1/kits/${tag.id}/pack`, { itemIds: [tv.id] })).status).toBe(400);
    await send(ann, "POST", `/api/v1/items/${tv.id}/away`, { note: "at the cabin" });
    expect((await send(ann, "POST", `/api/v1/kits/${tag.id}/unpack`, { itemIds: [tv.id] })).status).toBe(400);
    expect((await get(ann, tv.id)).away?.note).toBe("at the cabin");
  });

  it("checking a kit marks it checked; wanted things with its tag are still to get, and buying one makes it yours", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const { tag } = await campingKit(ann);
    await send(ann, "PATCH", `/api/v1/tags/${tag.id}`, { kit: true });
    const lantern = await ann.addItem({ name: "Lantern", wanted: true, tags: ["Camping"] });

    let kit = await json<Kit>(send(ann, "POST", `/api/v1/kits/${tag.id}/checked`, { here: 2, missing: 1 }));
    expect(kit.checkedAt).toBeTruthy();
    expect(kit.toGet).toBe(1);
    expect(kit.wanted.map((w) => w.name)).toEqual(["Lantern"]);

    const shopping = await json<ShoppingList>(ann.as("/api/v1/shopping"));
    expect(shopping.items.find((i) => i.id === lantern.id)).toMatchObject({ forKit: "Camping", quantity: 0, buy: 1 });
    expect(shopping.text).toContain("- Lantern (for Camping)");

    // Bought it: from the shopping list (a stock change) it's owned now, in the kit.
    expect((await send(ann, "POST", `/api/v1/items/${lantern.id}/stock`, { delta: 1 })).status).toBe(200);
    kit = await json<Kit>(ann.as(`/api/v1/kits/${tag.id}`));
    expect(kit.toGet).toBe(0);
    expect(kit.items.map((i) => i.name)).toContain("Lantern");
    expect((await json<ShoppingList>(ann.as("/api/v1/shopping"))).items.some((i) => i.id === lantern.id)).toBe(false);
  });

  it("deleting a kit's tag leaves its packed things away, without the kit; renaming onto another tag carries the kit over", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const { tent, tag } = await campingKit(ann);
    await send(ann, "PATCH", `/api/v1/tags/${tag.id}`, { kit: true });
    await send(ann, "POST", `/api/v1/kits/${tag.id}/pack`, { itemIds: [tent.id] });
    await ann.addItem({ name: "Map", tags: ["Outdoors"] });
    const renamed = await json<{ id: string; name: string; kit: boolean }>(send(ann, "PATCH", `/api/v1/tags/${tag.id}`, { name: "Outdoors" }));
    expect(renamed.kit).toBe(true);
    expect((await get(ann, tent.id)).away?.kit?.name).toBe("Outdoors");
    expect((await json<Kit>(ann.as(`/api/v1/kits/${renamed.id}`))).items.map((i) => i.name)).toContain("Map");

    expect((await send(ann, "DELETE", `/api/v1/tags/${renamed.id}`)).status).toBe(204);
    const still = await get(ann, tent.id);
    expect(still.away).toMatchObject({ kit: null });
  });
});

describe("away from its place", () => {
  it("away with a note, put back; search finds where it is instead", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const cooler = await ann.addItem({ name: "Cooler" });
    expect(await json(send(ann, "POST", `/api/v1/items/${cooler.id}/away`, { note: "in the car" }))).toEqual({ away: 1 });
    const away = await get(ann, cooler.id);
    expect(away.away).toMatchObject({ note: "in the car", kit: null });
    expect(await history(ann, cooler.id)).toContain("Away: in the car: Cooler");
    const found = await json<{ data: { id: string }[] }>(ann.as("/api/v1/items?q=car"));
    expect(found.data.map((i) => i.id)).toContain(cooler.id);

    expect(await json(send(ann, "DELETE", `/api/v1/items/${cooler.id}/away`))).toEqual({ back: 1 });
    expect((await get(ann, cooler.id)).away).toBeNull();
    expect(await json(send(ann, "DELETE", `/api/v1/items/${cooler.id}/away`))).toEqual({ back: 0 });
  });

  it("viewers can't pack, unpack or mark things away", async () => {
    const { db, user } = await setup();
    const ann = await user("ann");
    const bob = await user("bob");
    const { tag, tent } = await campingKit(ann);
    await send(ann, "PATCH", `/api/v1/tags/${tag.id}`, { kit: true });
    const bobId = (await db.query.user.findFirst({ where: (u, { eq }) => eq(u.name, "bob") }))!.id;
    await db.insert(member).values({ id: crypto.randomUUID(), organizationId: ann.householdId, userId: bobId, role: "viewer", createdAt: new Date() });
    const headers = { "x-household-id": ann.householdId };
    expect((await bob.as(`/api/v1/kits/${tag.id}`, { headers })).status).toBe(200);
    expect((await bob.as(`/api/v1/kits/${tag.id}/pack`, { method: "POST", headers, body: "{}" })).status).toBe(403);
    expect((await bob.as(`/api/v1/items/${tent.id}/away`, { method: "POST", headers, body: "{}" })).status).toBe(403);
    expect((await bob.as(`/api/v1/tags/${tag.id}`, { method: "PATCH", headers, body: JSON.stringify({ kit: false }) })).status).toBe(403);
  });
});
