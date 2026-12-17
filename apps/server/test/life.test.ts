/** A thing's life (lib/life.ts), dated notes, the install date, and photos dated by when they were taken (lib/exif-date.ts). */
import type { ItemLife, ItemListing, ItemNote } from "@ferret/shared";
import { describe, expect, it } from "vitest";
import { photoTakenOn } from "../src/lib/exif-date";
import { moveOf } from "../src/lib/life";
import { photo, setup } from "./helpers";

type User = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["user"]>>;
const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;
const send = (u: User, method: string, url: string, data?: object) => u.as(url, { method, ...(data ? { body: JSON.stringify(data) } : {}) });
const year = new Date().getFullYear();

/** A TIFF block with DateTimeOriginal (in the Exif IFD), as cameras write it. */
function tiff(taken: string, little = true) {
  const b = new Uint8Array(64);
  const v = new DataView(b.buffer);
  b.set(little ? [0x49, 0x49, 0x2a, 0x00] : [0x4d, 0x4d, 0x00, 0x2a]);
  v.setUint32(4, 8, little);
  v.setUint16(8, 1, little); // IFD0: one entry, the Exif IFD's offset
  v.setUint16(10, 0x8769, little);
  v.setUint16(12, 4, little);
  v.setUint32(14, 1, little);
  v.setUint32(18, 26, little);
  v.setUint16(26, 1, little); // Exif IFD: DateTimeOriginal
  v.setUint16(28, 0x9003, little);
  v.setUint16(30, 2, little);
  v.setUint32(32, 20, little);
  v.setUint32(36, 44, little);
  b.set(new TextEncoder().encode(`${taken}\0`), 44);
  return b;
}

/** A real JPEG with an APP1 Exif segment holding `taken`. */
async function jpegTaken(taken: string) {
  const body = await photo();
  const exif = new Uint8Array([...new TextEncoder().encode("Exif\0\0"), ...tiff(taken)]);
  const app1 = new Uint8Array([0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 0xff, ...exif]);
  return new Uint8Array([0xff, 0xd8, ...app1, ...body.subarray(2)]);
}

describe("photo dates", () => {
  it("reads the day taken from EXIF, little- or big-endian, in a JPEG or a bare chunk", async () => {
    expect(photoTakenOn(await jpegTaken("2019:03:14 09:26:53"), "2026-12-16")).toBe("2019-03-14");
    expect(photoTakenOn(new Uint8Array([0, 0, ...new TextEncoder().encode("Exif\0\0"), ...tiff("2021:07:04 12:00:00", false)]), "2026-12-16")).toBe("2021-07-04");
    // WebP's EXIF chunk: four bytes of size, then the TIFF block.
    expect(photoTakenOn(new Uint8Array([...new TextEncoder().encode("EXIF"), 64, 0, 0, 0, ...tiff("2020:01:02 03:04:05")]), "2026-12-16")).toBe("2020-01-02");
  });

  it("ignores what isn't a date taken: none, a camera clock in the future, nonsense", async () => {
    expect(photoTakenOn(await photo(), "2026-12-16")).toBeNull();
    expect(photoTakenOn(await jpegTaken("2031:01:01 00:00:00"), "2026-12-16")).toBeNull();
    expect(photoTakenOn(await jpegTaken("0000:00:00 00:00:00"), "2026-12-16")).toBeNull();
    expect(photoTakenOn(new Uint8Array([...new TextEncoder().encode("Exif\0\0II*\0"), 0xff, 0xff, 0xff, 0x7f]), "2026-12-16")).toBeNull();
  });
});

describe("a thing's life", () => {
  it("dates everything by when it happened: bought, installed, photos taken, notes, repairs, maintenance — then what's ahead", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const heater = await ann.addItem({ name: "Water heater", purchaseDate: "2019-03-01", installedOn: "2019-03-14", purchasePriceCents: 120000 });

    // The install date: on the item, its history, and its life counts from it.
    const got = await json<ItemListing>(ann.as(`/api/v1/items/${heater.id}`));
    expect(got).toMatchObject({ installedOn: "2019-03-14", lifespan: { since: "2019-03-14", sinceFrom: "installed" } });

    const old = await ann.upload(heater.id, await jpegTaken("2019:03:14 10:00:00"), "install.jpg");
    const today = await ann.upload(heater.id, await photo(), "now.jpg");
    expect((await ann.attachments(heater.id)).find((a) => a.id === old.id)).toBeTruthy();

    const note = await send(ann, "POST", `/api/v1/items/${heater.id}/notes`, { on: "2023-05-02", text: "Anode rod looked worn" });
    expect(note.status).toBe(201);
    const n = (await note.json()) as ItemNote;
    expect(n).toEqual({ id: n.id, itemId: heater.id, on: "2023-05-02", text: "Anode rod looked worn" });
    expect((await send(ann, "POST", `/api/v1/items/${heater.id}/notes`, { on: "2023-05-02", text: "  " })).status).toBe(422);

    expect((await send(ann, "POST", `/api/v1/items/${heater.id}/repairs`, { repairedOn: "2024-02-10", work: "New thermostat", costCents: 18000 })).status).toBe(201);
    const task = await json<{ id: string }>(send(ann, "POST", "/api/v1/maintenance", { title: "Flush the tank", itemId: heater.id, intervalCount: 1, intervalUnit: "year", dueOn: "2025-01-01" }));
    expect((await send(ann, "POST", `/api/v1/maintenance/${task.id}/done`, { doneOn: "2025-01-05", costCents: 0 })).status).toBeLessThan(300);
    expect((await send(ann, "POST", `/api/v1/items/${heater.id}/warranties`, { provider: "Rheem", startsOn: "2019-03-01", endsOn: `${year + 2}-03-01` })).status).toBe(201);

    const life = await json<ItemLife>(ann.as(`/api/v1/items/${heater.id}/life`));
    const past = life.events.filter((e) => !e.upcoming);
    expect(past.map((e) => [e.on, e.kind])).toEqual([
      ["2019-03-01", "bought"],
      ["2019-03-01", "warranty"],
      ["2019-03-14", "installed"],
      ["2019-03-14", "photos"],
      ["2023-05-02", "note"],
      ["2024-02-10", "repair"],
      ["2025-01-05", "maintenance"],
      [life.today, "photos"],
    ]);
    expect(past[0]).toMatchObject({ costCents: 120000 });
    expect(past[3]).toMatchObject({ photoIds: [old.id] });
    expect(past[4]).toMatchObject({ text: "Anode rod looked worn", noteId: n.id });
    expect(past[7]).toMatchObject({ photoIds: [today.id] });
    const ahead = life.events.filter((e) => e.upcoming);
    expect(ahead.map((e) => e.kind)).toEqual(expect.arrayContaining(["maintenance-due", "warranty-ends"]));
    expect(ahead.every((e) => e.on >= life.today || e.kind === "maintenance-due")).toBe(true);
    expect(ahead.map((e) => e.on)).toEqual([...ahead.map((e) => e.on)].sort());

    // A note changed, then removed; the history says so.
    expect(await json(send(ann, "PATCH", `/api/v1/item-notes/${n.id}`, { text: "Anode rod replaced soon" }))).toMatchObject({ text: "Anode rod replaced soon" });
    expect((await send(ann, "DELETE", `/api/v1/item-notes/${n.id}`)).status).toBe(204);
    expect((await json<ItemLife>(ann.as(`/api/v1/items/${heater.id}/life`))).events.some((e) => e.kind === "note")).toBe(false);
    const history = await json<{ data: { summary: string }[] }>(ann.as(`/api/v1/items/${heater.id}/history`));
    expect(history.data.map((h) => h.summary)).toEqual(expect.arrayContaining(["Note on Water heater (2023-05-02)", "Removed a note (2023-05-02)"]));
  });

  it("finds a thing by its dated notes", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const furnace = await ann.addItem({ name: "Furnace" });
    await send(ann, "POST", `/api/v1/items/${furnace.id}/notes`, { on: "2025-11-02", text: "Pilot light keeps going out" });
    expect((await ann.search("pilot light")).data.map((i) => i.id)).toContain(furnace.id);
  });

  it("starts at added when nothing else is known, takes moves from the history, and has nothing ahead once gone", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const home = await json<{ id: string }>(send(ann, "POST", "/api/v1/properties", { name: "Home" }));
    const garage = await json<{ id: string }>(send(ann, "POST", "/api/v1/locations", { name: "Garage", propertyId: home.id }));
    const ladder = await ann.addItem({ name: "Ladder", returnBy: `${year + 1}-01-01` });
    expect((await send(ann, "PATCH", `/api/v1/items/${ladder.id}`, { locationId: garage.id })).status).toBe(200);
    let life = await json<ItemLife>(ann.as(`/api/v1/items/${ladder.id}/life`));
    expect(life.events.map((e) => e.kind)).toEqual(["added", "moved", "return-by"]);
    expect(life.events[1]!.text).toMatch(/→ Garage$/);

    expect((await send(ann, "PATCH", `/api/v1/items/${ladder.id}`, { disposition: "sold", disposedOn: life.today, disposalCents: 5000 })).status).toBeLessThan(300);
    life = await json<ItemLife>(ann.as(`/api/v1/items/${ladder.id}/life`));
    expect(life.events.at(-1)).toMatchObject({ kind: "gone", detail: "sold", costCents: 5000 });
    expect(life.events.some((e) => e.upcoming)).toBe(false);
  });

  it("keeps notes to writers of the household", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const bob = await user("bob");
    const drill = await ann.addItem({ name: "Drill" });
    const n = await json<ItemNote>(send(ann, "POST", `/api/v1/items/${drill.id}/notes`, { on: "2025-01-01", text: "Chuck sticks" }));
    expect((await bob.as(`/api/v1/items/${drill.id}/life`)).status).toBe(404);
    expect((await send(bob, "PATCH", `/api/v1/item-notes/${n.id}`, { text: "x" })).status).toBe(404);
    expect((await send(bob, "DELETE", `/api/v1/item-notes/${n.id}`)).status).toBe(404);
  });
});

describe("moveOf", () => {
  it("takes the move out of a history line", () => {
    expect(moveOf("Moved Drill: Garage → Basement")).toBe("Garage → Basement");
    expect(moveOf("Moved Drill: Garage → Basement; brand set to DeWalt")).toBe("Garage → Basement");
    expect(moveOf("Moved Note: blue: Garage → Basement")).toBe("Garage → Basement");
    expect(moveOf("Drill: brand set to DeWalt")).toBeNull();
  });
});
