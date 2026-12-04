/** A collection that's a series in Hardcover or Comic Vine: its volumes, Want, and following (lib/series.ts). */
import { readFileSync } from "node:fs";
import type { AttentionItem, CollectionSeriesView, ReadingShelves, SeriesInfo } from "@ferret/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ComicVineIssues } from "../src/adapters/local/comicvine";
import { SERIES_QUERY, toSeries, toSeriesHits } from "../src/adapters/local/hardcover";
import { collectibleInfo, member, readingServer, readingSource } from "../src/db/schema";
import { HARDCOVER_TOKENS } from "../src/lib/hardcover";
import { saveServerKey } from "../src/lib/server-keys";
import { followSeries } from "../src/lib/series";
import type { Hardcover } from "../src/ports";
import { setup } from "./helpers";

type User = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["user"]>>;
const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;
const send = (u: User, method: string, url: string, data?: object) => u.as(url, { method, ...(data ? { body: JSON.stringify(data) } : {}) });

// Recorded from Hardcover: a search for "discworld rincewind", and that series (8 books, one per position).
const recorded = JSON.parse(readFileSync(new URL("./fixtures/hardcover-series.json", import.meta.url), "utf8")) as {
  search: { data: { search: { results: never } } };
  series: { data: { series_by_pk: Parameters<typeof toSeries>[0] } };
};
const RINCEWIND = toSeries(recorded.series.data.series_by_pk)!;

class FakeHardcover {
  info: SeriesInfo = structuredClone(RINCEWIND);
  asked = 0;
  async findSeries() {
    return toSeriesHits(recorded.search.data.search.results);
  }
  async series(id: string) {
    this.asked++;
    return id === this.info.id ? structuredClone(this.info) : null;
  }
}

async function household(connected = true) {
  const hardcover = new FakeHardcover();
  const env = await setup({ hardcover: hardcover as unknown as Hardcover });
  if (connected) await saveServerKey(env.db, env.config.FILES_KEY, HARDCOVER_TOKENS, JSON.stringify({ access: "a", refresh: "r", expiresAt: Date.now() + 86_400_000 }));
  const ann = await env.user("ann");
  const shelf = await json<{ id: string }>(send(ann, "POST", "/api/v1/collections", { name: "Rincewind" }));
  return { ...env, hardcover, ann, shelf };
}

describe("Hardcover's answers", () => {
  it("one book per position, with its ISBN, date, cover and link; the search's series", () => {
    expect(SERIES_QUERY).toContain("distinct_on: position");
    expect(RINCEWIND).toMatchObject({ source: "hardcover", id: "10256", name: "Discworld - Rincewind", author: "Terry Pratchett" });
    expect(RINCEWIND.volumes.map((v) => v.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(RINCEWIND.volumes[0]).toMatchObject({ title: "The Colour Of Magic", released: "1983-12-01", isbn: expect.stringMatching(/^97[89]\d{10}$/), label: null });
    expect(RINCEWIND.volumes[0]!.url).toMatch(/^https:\/\/hardcover\.app\/books\//);
    const hits = toSeriesHits(recorded.search.data.search.results);
    expect(hits[0]).toMatchObject({ source: "hardcover", name: expect.stringContaining("Rincewind"), author: "Terry Pratchett" });
  });
});

describe("a collection's series", () => {
  it("needs Hardcover connected", async () => {
    const { ann, shelf } = await household(false);
    expect(await json<CollectionSeriesView>(ann.as(`/api/v1/collections/${shelf.id}/series`))).toMatchObject({ link: null, sources: [] });
    expect((await ann.as(`/api/v1/collections/${shelf.id}/series/search?q=rincewind`)).status).toBe(409);
  });

  it("lists every volume: on the shelf (by number or ISBN), on a book server, missing — and Want puts one on the want list", async () => {
    const { ann, shelf, db } = await household();
    const hits = await json<{ data: { id: string }[] }>(ann.as(`/api/v1/collections/${shelf.id}/series/search?q=rincewind`));
    expect(hits.data.length).toBeGreaterThan(0);
    // Owned: #1 by number, Sourcery (#3) by its ISBN.
    const colour = await ann.addItem({ name: "The Colour of Magic", collectionId: shelf.id, collectionNumber: 1 });
    await ann.addItem({ name: "Sourcery (paperback)", barcode: RINCEWIND.volumes[2]!.isbn!, collectionId: shelf.id });
    // Eric is on Kavita, with no thing of its own.
    const householdId = ann.householdId;
    const annId = (await db.query.user.findFirst({ where: (u, { eq }) => eq(u.name, "ann") }))!.id;
    const [server] = await db.insert(readingServer).values({ householdId, kind: "kavita", name: "Kavita", url: "http://books.example", signInSealed: "x", createdBy: annId }).returning();
    await db.insert(readingSource).values({ householdId, serverId: server!.id, externalId: "9", format: "ebook", title: "Eric", authors: ["Terry Pratchett"], series: "Discworld - Rincewind", position: 4, titleKey: "eric|pratchett", lastSeenAt: new Date() });

    const view = await json<CollectionSeriesView>(send(ann, "PUT", `/api/v1/collections/${shelf.id}/series`, { source: "hardcover", id: "10256" }));
    expect(view.link).toMatchObject({ source: "hardcover", name: "Discworld - Rincewind", followed: true });
    const state = Object.fromEntries(view.volumes.map((v) => [v.position, v.state]));
    expect(state).toEqual({ 1: "owned", 2: "missing", 3: "owned", 4: "elsewhere", 5: "missing", 6: "missing", 7: "missing", 8: "missing" });
    expect(view.volumes[3]!.servers).toEqual(["Kavita"]);
    // Typed in by hand with no ISBN: it gets #1's, so the barcode look-up brings its cover (its history says so).
    expect(await json<{ barcode: string }>(ann.as(`/api/v1/items/${colour.id}`))).toMatchObject({ barcode: RINCEWIND.volumes[0]!.isbn });
    expect(view.volumes.some((v) => v.isNew)).toBe(false);
    // The Reading screen lists it with how many are out.
    const shelves = await json<ReadingShelves>(ann.as("/api/v1/reading"));
    expect(shelves.series).toMatchObject([{ id: shelf.id, owned: 2, total: 8, followed: true }]);

    const wanted = await send(ann, "POST", `/api/v1/collections/${shelf.id}/series/want`, { position: 2 });
    expect(wanted.status).toBe(201);
    const { itemId } = (await wanted.json()) as { itemId: string };
    const thing = await json<{ name: string; wanted: boolean; collectionNumber: number; barcode: string; brand: string }>(ann.as(`/api/v1/items/${itemId}`));
    expect(thing).toMatchObject({ name: "The Light Fantastic", wanted: true, collectionNumber: 2, barcode: RINCEWIND.volumes[1]!.isbn, brand: "Terry Pratchett" });
    const after = await json<CollectionSeriesView>(ann.as(`/api/v1/collections/${shelf.id}/series`));
    expect(after.volumes[1]).toMatchObject({ state: "wanted", itemId });
    // Wanting it again changes nothing.
    expect(((await json<{ itemId: string }>(send(ann, "POST", `/api/v1/collections/${shelf.id}/series/want`, { position: 2 }))) as { itemId: string }).itemId).toBe(itemId);

    expect((await send(ann, "DELETE", `/api/v1/collections/${shelf.id}/series`)).status).toBe(204);
    expect(await json<CollectionSeriesView>(ann.as(`/api/v1/collections/${shelf.id}/series`))).toMatchObject({ link: null });
  });

  it("a followed series: a volume that comes out shows in the bell until it's wanted or put aside", async () => {
    const { ann, shelf, db, deps, config, hardcover } = await household();
    await send(ann, "PUT", `/api/v1/collections/${shelf.id}/series`, { source: "hardcover", id: "10256" });
    const bell = async () => (await json<{ data: AttentionItem[] }>(ann.as("/api/v1/attention"))).data.filter((a) => a.id === `series-${shelf.id}`);
    expect(await bell()).toEqual([]);

    // Hardcover lists a ninth, out yesterday, and a tenth not out till next year.
    hardcover.info.volumes.push({ position: 9, label: null, title: "The Ninth", released: "2026-12-03", isbn: null, cover: null, url: null });
    hardcover.info.volumes.push({ position: 10, label: null, title: "The Tenth", released: "2099-10-01", isbn: null, cover: null, url: null });
    // Asked within the day: not asked again.
    await followSeries(deps as never, config.FILES_KEY, async () => "2026-12-04");
    expect(await bell()).toEqual([]);
    await db.update(collectibleInfo).set({ fetchedAt: new Date(Date.now() - 2 * 86_400_000) }).where(eq(collectibleInfo.key, "series:hardcover:10256"));
    expect(await followSeries(deps as never, config.FILES_KEY, async () => "2026-12-04")).toEqual({ added: 1 });
    const [entry] = await bell();
    expect(entry).toMatchObject({ kind: "library", title: "A new volume of Rincewind is out", href: `#/collection/${shelf.id}` });
    const view = await json<CollectionSeriesView>(ann.as(`/api/v1/collections/${shelf.id}/series`));
    expect(view.volumes.find((v) => v.position === 9)).toMatchObject({ isNew: true, state: "missing" });
    expect(view.volumes.find((v) => v.position === 10)).toMatchObject({ isNew: false, state: "coming" });

    // Wanted: out of the bell. Run again: nothing new.
    await send(ann, "POST", `/api/v1/collections/${shelf.id}/series/want`, { position: 9 });
    expect(await bell()).toEqual([]);
    await db.update(collectibleInfo).set({ fetchedAt: new Date(0) }).where(eq(collectibleInfo.key, "series:hardcover:10256"));
    expect(await followSeries(deps as never, config.FILES_KEY, async () => "2026-12-04")).toEqual({ added: 0 });

    // The tenth comes out; put aside instead.
    await db.update(collectibleInfo).set({ fetchedAt: new Date(0) }).where(eq(collectibleInfo.key, "series:hardcover:10256"));
    await followSeries(deps as never, config.FILES_KEY, async () => "2099-10-02");
    expect(await bell()).toHaveLength(1);
    expect((await send(ann, "POST", `/api/v1/collections/${shelf.id}/series/seen`)).status).toBe(204);
    expect(await bell()).toEqual([]);
  });

  it("not followed: never in the bell", async () => {
    const { ann, shelf, db, deps, config, hardcover } = await household();
    await send(ann, "PUT", `/api/v1/collections/${shelf.id}/series`, { source: "hardcover", id: "10256", followed: false });
    hardcover.info.volumes.push({ position: 9, label: null, title: "The Ninth", released: "2026-12-03", isbn: null, cover: null, url: null });
    await db.update(collectibleInfo).set({ fetchedAt: new Date(0) }).where(eq(collectibleInfo.key, "series:hardcover:10256"));
    expect(await followSeries(deps as never, config.FILES_KEY, async () => "2026-12-04")).toEqual({ added: 0 });
  });

  it("a viewer can look but not change it", async () => {
    const { ann, shelf, user, db } = await household();
    await send(ann, "PUT", `/api/v1/collections/${shelf.id}/series`, { source: "hardcover", id: "10256" });
    const vic = await user("vic");
    const vicId = (await db.query.user.findFirst({ where: (u, { eq }) => eq(u.name, "vic") }))!.id;
    await db.insert(member).values({ id: crypto.randomUUID(), organizationId: ann.householdId, userId: vicId, role: "viewer", createdAt: new Date() });
    const asAnn = { headers: { "x-household-id": ann.householdId } };
    const loose = await ann.addItem({ name: "The Light Fantastic", collectionId: shelf.id, collectionNumber: 2 });
    expect((await vic.as(`/api/v1/collections/${shelf.id}/series`, asAnn)).status).toBe(200);
    // A viewer looking changes nothing (the ISBN waits for someone who can write).
    expect(await json<{ barcode: string | null }>(ann.as(`/api/v1/items/${loose.id}`))).toMatchObject({ barcode: null });
    expect((await vic.as(`/api/v1/collections/${shelf.id}/series/want`, { ...asAnn, method: "POST", body: JSON.stringify({ position: 2 }) })).status).toBe(403);
    expect((await vic.as(`/api/v1/collections/${shelf.id}/series`, { ...asAnn, method: "DELETE" })).status).toBe(403);
  });
});

describe("Comic Vine's series", () => {
  // Recorded from Comic Vine: volumes named "saga", Saga (2012), and its first issues.
  const calls = JSON.parse(readFileSync(new URL("./fixtures/comicvine-series.json", import.meta.url), "utf8")) as { path: string; params: Record<string, string>; body: unknown }[];
  const fetcher = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    const found = calls.find((c) => c.path === url.pathname && (c.path !== "/api/search/" || url.searchParams.get("resources") === c.params.resources));
    return new Response(JSON.stringify(found?.body ?? { status_code: 101, error: "Object Not Found", results: [] }), { status: found ? 200 : 404 });
  }) as typeof fetch;

  it("finds volumes by name, and lists a volume's issues in order", async () => {
    const cv = new ComicVineIssues(fetcher);
    const hits = await cv.findSeries("k", "saga");
    expect(hits[0]).toMatchObject({ source: "comicvine", name: expect.any(String) });
    const saga = calls.find((c) => c.path.startsWith("/api/volume/"))!.path.match(/4050-(\d+)/)![1]!;
    const s = await cv.series("k", saga);
    expect(s).toMatchObject({ source: "comicvine", id: saga, name: "Saga (2012)", author: "Image" });
    expect(s!.volumes.slice(0, 2)).toEqual([
      expect.objectContaining({ position: 1, title: "Chapter One", released: "2012-03-14" }),
      expect.objectContaining({ position: 2, title: "Chapter Two" }),
    ]);
  });
});
