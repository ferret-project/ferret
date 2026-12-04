/** Reading (lib/reading.ts): each person's own reading of the household's books, and series as numbered collections. */
import type { CollectionSummary, ItemListing, ItemReading, ReadingShelves } from "@ferret/shared";
import { describe, expect, it } from "vitest";
import { member } from "../src/db/schema";
import { WebhookError, type WebhookSender } from "../src/ports";
import { isBookBarcode } from "../src/lib/reading";
import { FakeAi, setup } from "./helpers";

type User = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["user"]>>;
const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;
const send = (u: User, method: string, url: string, data?: object, headers?: Record<string, string>) =>
  u.as(url, { method, ...(data ? { body: JSON.stringify(data) } : {}), ...(headers ? { headers } : {}) });
const reading = (u: User, id: string, data: object, headers?: Record<string, string>) => json<ItemReading>(send(u, "PUT", `/api/v1/items/${id}/reading`, data, headers));
const history = async (u: User, id: string) => (await json<{ data: { summary: string | null }[] }>(u.as(`/api/v1/items/${id}/history`))).data.map((h) => h.summary);

class FakeSender implements WebhookSender {
  posts: { body: { type: string; data: Record<string, any> }; raw: string }[] = [];
  async post(_url: string, raw: string) {
    this.posts.push({ raw, body: JSON.parse(raw) });
    if (raw === "") throw new WebhookError("never");
    return { status: 200 };
  }
}

/** Ann, with Bob in her household (a member, or a viewer). */
async function household(role: "member" | "viewer" = "member", opts: Parameters<typeof setup>[0] = {}) {
  const t = await setup(opts);
  const ann = await t.user("ann");
  const bob = await t.user("bob");
  const bobId = (await t.db.query.user.findFirst({ where: (u, { eq }) => eq(u.name, "bob") }))!.id;
  await t.db.insert(member).values({ id: crypto.randomUUID(), organizationId: ann.householdId, userId: bobId, role, createdAt: new Date() });
  return { ...t, ann, bob, asAnn: { "x-household-id": ann.householdId } };
}

describe("books", () => {
  it("a book is a thing with an ISBN, or a book or comic collectible — 979-0 is sheet music", async () => {
    expect(isBookBarcode("9780141439471")).toBe(true);
    expect(isBookBarcode("978-0-14-143947-1")).toBe(true);
    expect(isBookBarcode("9791032305690")).toBe(true);
    expect(isBookBarcode("9790060115208")).toBe(false); // ISMN
    expect(isBookBarcode("0012345678905")).toBe(false);
    const { user } = await setup();
    const ann = await user("ann");
    const book = await ann.addItem({ name: "Frankenstein", barcode: "9780141439471" });
    const comic = await ann.addItem({ name: "Saga #1", collectible: { kind: "comic", id: "4000-123" } });
    const drill = await ann.addItem({ name: "Drill", barcode: "0012345678905" });
    expect((await json<ItemReading>(ann.as(`/api/v1/items/${book.id}/reading`))).isBook).toBe(true);
    expect((await json<ItemReading>(ann.as(`/api/v1/items/${comic.id}/reading`))).isBook).toBe(true);
    expect((await json<ItemReading>(ann.as(`/api/v1/items/${drill.id}/reading`))).isBook).toBe(false);
    expect((await send(ann, "PUT", `/api/v1/items/${drill.id}/reading`, { status: "reading" })).status).toBe(409);
  });
});

describe("reading", () => {
  it("start, progress by format, finish — then re-read; status, to-read and rating are the person's own", async () => {
    const { ann, bob, asAnn } = await household();
    const book = await ann.addItem({ name: "Dune", brand: "Frank Herbert", barcode: "9780441172719" });

    let r = await reading(ann, book.id, { toRead: true, rating: 4 });
    expect(r).toMatchObject({ status: "none", toRead: true, rating: 4, reads: [], timesRead: 0 });

    // Progress starts a read (and takes it off to-read).
    r = await reading(ann, book.id, { format: "ebook", percent: 40, on: "2026-03-01" });
    expect(r).toMatchObject({ status: "reading", toRead: false });
    expect(r.progress).toMatchObject([{ format: "ebook", percent: 40, source: "hand" }]);
    expect(r.reads).toMatchObject([{ format: "ebook", startedOn: "2026-03-01", finishedOn: null }]);

    // Bob sees Ann reading it — not her rating.
    let theirs = await json<ItemReading>(bob.as(`/api/v1/items/${book.id}/reading`, { headers: asAnn }));
    expect(theirs).toMatchObject({ status: "none", rating: null, household: [{ name: "ann", status: "reading", format: "ebook", finishedOn: null }] });
    expect(JSON.stringify(theirs)).not.toContain('"rating":4');

    r = await reading(ann, book.id, { status: "finished", on: "2026-03-20" });
    expect(r).toMatchObject({ status: "finished", timesRead: 1, reads: [{ format: "ebook", startedOn: "2026-03-01", finishedOn: "2026-03-20", outcome: "finished" }] });
    theirs = await json<ItemReading>(bob.as(`/api/v1/items/${book.id}/reading`, { headers: asAnn }));
    expect(theirs.household).toEqual([{ name: "ann", status: "finished", format: "ebook", finishedOn: "2026-03-20" }]);

    // A re-read on the audiobook.
    r = await reading(ann, book.id, { status: "reading", format: "audio", on: "2026-06-01" });
    r = await reading(ann, book.id, { format: "audio", seconds: 7800 });
    r = await reading(ann, book.id, { status: "finished", on: "2026-06-10" });
    expect(r.timesRead).toBe(2);
    expect(r.reads.map((x) => x.format)).toEqual(["audio", "ebook"]);

    // Correct a read's dates, then remove it: the status follows the newest read.
    const audio = r.reads[0]!;
    r = await json<ItemReading>(send(ann, "PATCH", `/api/v1/items/${book.id}/reads/${audio.id}`, { startedOn: "2026-05-30" }));
    expect(r.reads[0]).toMatchObject({ startedOn: "2026-05-30" });
    expect((await send(ann, "PATCH", `/api/v1/items/${book.id}/reads/${audio.id}`, { startedOn: "2026-07-01" })).status).toBe(422);
    // Not Bob's to change.
    expect((await send(bob, "DELETE", `/api/v1/items/${book.id}/reads/${audio.id}`, undefined, asAnn)).status).toBe(404);
    r = await json<ItemReading>(send(ann, "DELETE", `/api/v1/items/${book.id}/reads/${audio.id}`));
    expect(r).toMatchObject({ status: "finished", timesRead: 1 });

    // Didn't finish; then not reading after all drops a read that was only started.
    const other = await ann.addItem({ name: "Ulysses", barcode: "9780679722762" });
    r = await reading(ann, other.id, { status: "reading" });
    r = await reading(ann, other.id, { status: "none" });
    expect(r).toMatchObject({ status: "none", reads: [] });
    r = await reading(ann, other.id, { status: "abandoned" });
    expect(r.reads).toMatchObject([{ outcome: "abandoned" }]);
    expect(r.timesRead).toBe(0);

    // None of it is in the thing's history.
    expect((await history(ann, book.id)).join(" ")).not.toMatch(/read|finished/i);
  });

  it("a read started as a printed copy takes the format its progress is given in — unless the print has progress too", async () => {
    const { ann } = await household();
    const dune = await ann.addItem({ name: "Dune", barcode: "9780441172719" });
    await reading(ann, dune.id, { status: "reading" });
    let r = await reading(ann, dune.id, { format: "ebook", percent: 20 });
    expect(r.reads).toMatchObject([{ format: "ebook", finishedOn: null }]);
    // Reading both: the print has its own place, so the read keeps its format.
    const emma = await ann.addItem({ name: "Emma", barcode: "9780141439587" });
    await reading(ann, emma.id, { format: "print", percent: 30 });
    r = await reading(ann, emma.id, { format: "audio", percent: 5 });
    expect(r.reads).toMatchObject([{ format: "print", finishedOn: null }]);
  });

  it("the Reading screen: reading now, to read, read this year, series, recently added, and each person's count", async () => {
    const { ann, bob, asAnn } = await household();
    const year = new Date().getFullYear();
    const dune = await ann.addItem({ name: "Dune", barcode: "9780441172719" });
    const emma = await ann.addItem({ name: "Emma", barcode: "9780141439587" });
    const saga = await json<{ id: string }>(send(ann, "POST", "/api/v1/collections", { name: "Saga" }));
    const one = await ann.addItem({ name: "Saga Vol. 1", barcode: "9781607066019", collectionId: saga.id, collectionNumber: 1 });
    await ann.addItem({ name: "Saga Vol. 3", collectionId: saga.id, collectionNumber: 3, wanted: true });
    await ann.addItem({ name: "Drill" });

    await reading(ann, dune.id, { percent: 10 });
    await reading(ann, emma.id, { toRead: true });
    await reading(ann, one.id, { status: "finished", on: `${year}-01-15` });
    await reading(bob, one.id, { status: "finished", on: `${year}-02-01` }, asAnn);
    await reading(bob, dune.id, { status: "reading" }, asAnn);

    const s = await json<ReadingShelves>(ann.as("/api/v1/reading"));
    expect(s.continue.map((b) => [b.item.name, b.progress?.percent, b.alsoReading])).toEqual([["Dune", 10, ["bob"]]]);
    expect(s.toRead.map((b) => b.item.name)).toEqual(["Emma"]);
    expect(s.readThisYear).toMatchObject({ year, count: 1 });
    expect(s.readThisYear.books.map((b) => [b.item.name, b.finishedOn])).toEqual([["Saga Vol. 1", `${year}-01-15`]]);
    expect(s.series).toMatchObject([{ id: saga.id, name: "Saga", owned: 1, wanted: 1, total: null, followed: false }]);
    expect(s.recent.map((b) => b.item.name)).toEqual(["Saga Vol. 1", "Emma"]); // books only, newest first — Dune is on Continue
    expect(s.household.map((h) => [h.name, h.count]).sort()).toEqual([["ann", 1], ["bob", 1]]);
  });

  it("viewers keep their own reading; read-only keys can't; reading leaves with the person", async () => {
    const { ann, bob, asAnn, db } = await household("viewer");
    const book = await ann.addItem({ name: "Dune", barcode: "9780441172719" });
    expect((await send(bob, "PUT", `/api/v1/items/${book.id}/reading`, { status: "reading" }, asAnn)).status).toBe(200);
    // …but still can't change the book itself.
    expect((await send(bob, "PATCH", `/api/v1/items/${book.id}`, { name: "Mine" }, asAnn)).status).toBe(403);

    const key = await json<{ key: string }>(send(ann, "POST", "/api/v1/api-keys", { name: "cli", readOnly: true }));
    const byKey = { Cookie: "", Authorization: `Bearer ${key.key}` };
    expect((await ann.as(`/api/v1/items/${book.id}/reading`, { headers: byKey })).status).toBe(200);
    expect((await ann.as(`/api/v1/items/${book.id}/reading`, { method: "PUT", body: JSON.stringify({ status: "reading" }), headers: byKey })).status).toBe(403);

    // Bob leaves Ann's household: his reading there goes.
    const bobMember = await db.query.member.findFirst({ where: (m, { and, eq }) => and(eq(m.organizationId, ann.householdId), eq(m.role, "viewer")) });
    const removed = await send(ann, "POST", "/api/auth/organization/remove-member", { memberIdOrEmail: bobMember!.id, organizationId: ann.householdId });
    expect(removed.status).toBe(200);
    expect((await db.query.itemReader.findMany()).filter((r) => r.userId === bobMember!.userId)).toEqual([]);
  });

  it("finishing sends book.finished — who, which format — and never the rating", async () => {
    const sender = new FakeSender();
    const { ann, jobs } = await household("member", { webhooks: sender });
    await send(ann, "POST", "/api/v1/webhooks", { name: "n8n", url: "https://hooks.example.com/x", events: ["book.finished"] });
    const book = await ann.addItem({ name: "Dune", barcode: "9780441172719" });
    await reading(ann, book.id, { status: "reading", format: "audio", rating: 5 });
    await reading(ann, book.id, { status: "finished", on: "2026-04-02" });
    await jobs.drain();
    expect(sender.posts.map((p) => p.body.type)).toEqual(["book.finished"]);
    expect(sender.posts[0]!.body.data).toMatchObject({ item: { id: book.id, name: "Dune" }, person: "ann", format: "audio", finishedOn: "2026-04-02" });
    expect(sender.posts[0]!.raw).not.toContain("rating");
  });

  it("merging two copies keeps the reading; the kept one's wins where both have it", async () => {
    const { ann } = await household();
    const a = await ann.addItem({ name: "Dune", barcode: "9780441172719" });
    const b = await ann.addItem({ name: "Dune (paperback)", barcode: "9780441172719", collectionNumber: 1 });
    await reading(ann, b.id, { status: "finished", on: "2025-05-01" });
    await send(ann, "POST", `/api/v1/items/${a.id}/merge`, { from: b.id, take: [] });
    const r = await json<ItemReading>(ann.as(`/api/v1/items/${a.id}/reading`));
    expect(r).toMatchObject({ status: "finished", timesRead: 1 });
    expect((await json<ItemListing>(ann.as(`/api/v1/items/${a.id}`))).collectionNumber).toBe(1);
  });
});

describe("Ask and reading", () => {
  it("answers about the asker's own reading, citing the book — never someone else's", async () => {
    const ai = new FakeAi([{ answer: "Dune, which you finished in April.", found: true, sources: [1] }]);
    const { ann, bob, asAnn } = await household("member", { ai });
    const dune = await ann.addItem({ name: "Dune", brand: "Frank Herbert", barcode: "9780441172719" });
    const emma = await ann.addItem({ name: "Emma", barcode: "9780141439587" });
    await reading(ann, dune.id, { status: "reading", format: "audio", on: "2026-03-10" });
    await reading(ann, dune.id, { status: "finished", on: "2026-04-02" });
    await reading(bob, emma.id, { status: "reading", on: "2026-03-12" }, asAnn);
    const res = await send(ann, "POST", "/api/v1/ask", { question: "what was I reading last spring?" });
    expect(await res.json()).toMatchObject({ found: true, citations: [{ itemId: dune.id, itemName: "Dune" }] });
    const prompt = ai.calls.at(-1)!.prompt;
    expect(prompt).toContain("The person asking, about the book Dune by Frank Herbert: finished on 2026-04-02 (started 2026-03-10) — listened to the audiobook.");
    expect(prompt).not.toContain("about the book Emma");
  });
});

describe("collection order", () => {
  it("a thing's number and label in its collection: in its history, in search", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const saga = await json<CollectionSummary>(send(ann, "POST", "/api/v1/collections", { name: "Saga" }));
    const v3 = await ann.addItem({ name: "Saga Volume Three", collectionId: saga.id });
    await send(ann, "PATCH", `/api/v1/items/${v3.id}`, { collectionNumber: 3 });
    expect(await history(ann, v3.id)).toContain("Saga Volume Three: number in its collection: #3");
    await send(ann, "PATCH", `/api/v1/items/${v3.id}`, { collectionLabel: "Vol. 3" });
    expect((await json<ItemListing>(ann.as(`/api/v1/items/${v3.id}`))).collectionLabel).toBe("Vol. 3");
    expect((await ann.search("saga 3")).data.map((i) => i.name)).toContain("Saga Volume Three");
  });
});
