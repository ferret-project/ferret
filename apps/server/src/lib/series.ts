/**
 * A collection that's a series in a book catalog — Hardcover (books, once the server admin connected it) or Comic Vine
 * (comics, with its key saved). The collection's page lists every volume as **on the shelf** (a thing in it), **wanted**,
 * **on Kavita** (a book server's title with no thing: lib/reading-servers.ts), **missing** or **not out yet**; Want on a
 * missing one makes a wanted thing in the collection (on the want list and the Shopping list; Bought makes it owned).
 * Nothing is made until someone taps.
 *
 * - What the catalog says is public, so it's kept in the server's shared collector book (collectible_info,
 *   `series:<source>:<id>`): a week for the page, a day for following.
 * - **Following** (the default when a series is set): the daily job asks again, and a volume that has come out since
 *   (by its date, or new in the list) goes into `news` — the bell says so until it's wanted, owned or put aside.
 *   `known` holds the positions already out, so a series set today doesn't light the bell for 40 old books.
 */
import { type CollectionSeriesLink, type CollectionSeriesView, type SeriesHit, type SeriesInfo, type SeriesSource, type SeriesVolumeState, itemInput } from "@ferret/shared";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { collectibleInfo, collection, item, readingServer, readingSource } from "../db/schema";
import type { Deps } from "../ports";
import { catalogOf } from "./collectibles";
import { hardcoverConnected } from "./hardcover";
import { householdLocale, todayFor } from "./household-time";
import { type Caller, createItem, itemScope, notFound, updateItem } from "./inventory";
import { surname, titleKey, titleWords } from "./reading-match";
import { inList } from "./sql";

export const SERIES_FOLLOW_JOB = "series.follow";
const DAY = 86_400_000;
const PAGE_FRESH_MS = 7 * DAY;
const FOLLOW_FRESH_MS = 20 * 60 * 60 * 1000;
// not translated (names of services)
const SOURCE_NAMES: Record<SeriesSource, string> = { hardcover: "Hardcover", comicvine: "Comic Vine" };

type SeriesDeps = Pick<Deps, "db" | "hardcover" | "collectibles">;

/** The catalogs this server can ask. */
export async function seriesSources(deps: SeriesDeps, filesKey: string): Promise<SeriesSource[]> {
  const out: SeriesSource[] = [];
  if (deps.hardcover?.series && (await hardcoverConnected(deps.db))) out.push("hardcover");
  if (deps.collectibles?.comic?.series && (await catalogOf(deps, filesKey, "comic").then(() => true, () => false))) out.push("comicvine");
  return out;
}

function off(source: SeriesSource): never {
  throw new HTTPException(409, {
    message: source === "hardcover" ? "Hardcover isn't connected on this server — the server admin can connect it in Settings → Server" : "Comic Vine look-ups aren't switched on on this server",
  });
}

/** A catalog that didn't answer: words people can act on. */
function unanswered(source: SeriesSource, err: unknown): never {
  if (err instanceof HTTPException) throw err;
  throw new HTTPException(502, { message: `${SOURCE_NAMES[source]} didn't answer — try again in a while` });
}

async function ask(deps: SeriesDeps, filesKey: string, source: SeriesSource, id: string): Promise<SeriesInfo | null> {
  if (source === "hardcover") {
    if (!deps.hardcover?.series || !(await hardcoverConnected(deps.db))) off(source);
    return deps.hardcover.series(id);
  }
  const { catalog, key } = await catalogOf(deps, filesKey, "comic");
  if (!catalog.series) off(source);
  return catalog.series(key, id);
}

const bookKey = (source: SeriesSource, id: string) => `series:${source}:${id}`;

/** The series, from the collector book if fresh enough, else asked (and kept); a catalog that fails falls back on what was kept. */
async function seriesFor(deps: SeriesDeps, filesKey: string, source: SeriesSource, id: string, freshMs: number): Promise<{ info: SeriesInfo; checkedAt: Date } | null> {
  const key = bookKey(source, id);
  const [row] = await deps.db.select().from(collectibleInfo).where(eq(collectibleInfo.key, key));
  if (row && Date.now() - row.fetchedAt.getTime() < freshMs) return { info: row.info as SeriesInfo, checkedAt: row.fetchedAt };
  try {
    const fresh = await ask(deps, filesKey, source, id);
    if (!fresh) return row ? { info: row.info as SeriesInfo, checkedAt: row.fetchedAt } : null;
    const now = new Date();
    await deps.db.insert(collectibleInfo).values({ key, info: fresh, fetchedAt: now }).onConflictDoUpdate({ target: collectibleInfo.key, set: { info: fresh, fetchedAt: now } });
    return { info: fresh, checkedAt: now };
  } catch (err) {
    if (row) return { info: row.info as SeriesInfo, checkedAt: row.fetchedAt };
    unanswered(source, err);
  }
}

/** Series of this name in a catalog, to pick from. */
export async function findSeries(v: Caller, filesKey: string, source: SeriesSource, query: string): Promise<SeriesHit[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    if (source === "hardcover") {
      if (!v.deps.hardcover?.findSeries || !(await hardcoverConnected(v.db))) off(source);
      return await v.deps.hardcover.findSeries(q);
    }
    const { catalog, key } = await catalogOf(v.deps, filesKey, "comic");
    if (!catalog.findSeries) off(source);
    return await catalog.findSeries(key, q);
  } catch (err) {
    unanswered(source, err);
  }
}

async function collectionRow(v: Caller, id: string) {
  const [row] = await v.db.select().from(collection).where(and(eq(collection.id, id), eq(collection.householdId, v.householdId), isNull(collection.deletedAt)));
  if (!row) throw notFound("Collection");
  return row;
}

/** Positions out by today (a volume with no date counts as out). */
const outBy = (info: SeriesInfo, today: string) => info.volumes.filter((x) => !x.released || x.released <= today).map((x) => x.position);

/** Sets the collection's series (checked in its catalog), followed unless asked not to. */
export async function setCollectionSeries(v: Caller, filesKey: string, collectionId: string, input: { source: SeriesSource; id: string; followed: boolean }) {
  const row = await collectionRow(v, collectionId);
  const found = await seriesFor(v.deps, filesKey, input.source, input.id, row.series?.source === input.source && row.series.id === input.id ? PAGE_FRESH_MS : 0);
  if (!found) throw new HTTPException(404, { message: `${SOURCE_NAMES[input.source]} has no such series` });
  const same = row.series?.source === input.source && row.series.id === input.id;
  const link: CollectionSeriesLink = {
    source: input.source,
    id: input.id,
    name: found.info.name,
    followed: input.followed,
    known: same ? row.series!.known : outBy(found.info, todayFor(v)),
    news: same ? row.series!.news : [],
  };
  await v.db.update(collection).set({ series: link, updatedAt: new Date() }).where(eq(collection.id, row.id));
  const view = await collectionSeries(v, filesKey, collectionId);
  await fillIsbns(v, view);
  return view;
}

/** No series for the collection any more; its things stay as they are. */
export async function clearCollectionSeries(v: Caller, collectionId: string) {
  const row = await collectionRow(v, collectionId);
  await v.db.update(collection).set({ series: null, updatedAt: new Date() }).where(eq(collection.id, row.id));
}

const norm = (s: string | null | undefined) => titleWords(s ?? "");

/** Every volume of the collection's series, and where each one is. */
export async function collectionSeries(v: Caller, filesKey: string, collectionId: string): Promise<CollectionSeriesView> {
  const row = await collectionRow(v, collectionId);
  const sources = await seriesSources(v.deps, filesKey);
  const link = row.series;
  if (!link) return { link: null, sources, author: null, complete: null, volumes: [], checkedAt: null };
  const found = await seriesFor(v.deps, filesKey, link.source, link.id, PAGE_FRESH_MS).catch((err: unknown) => {
    if (err instanceof HTTPException && err.status === 409) return null; // the catalog was switched off: the link stays
    throw err;
  });
  const info = found?.info;
  const view = { link: { source: link.source, id: link.id, name: link.name, followed: link.followed, url: info?.url ?? null }, sources, author: info?.author ?? null, complete: info?.complete ?? null };
  if (!info) return { ...view, volumes: [], checkedAt: null };
  const today = todayFor(v);

  // The collection's things (owned and wanted): by number, else ISBN, else title. Each is used once.
  const things = await v.db
    .select({ id: item.id, name: item.name, barcode: item.barcode, number: item.collectionNumber, wanted: item.wanted })
    .from(item)
    .where(and(itemScope(v, { wanted: "include", gone: "include" }), eq(item.collectionId, row.id)));
  const used = new Set<string>();
  const thingFor = (position: number, isbn: string | null, title: string) => {
    const pick = (t: (typeof things)[number] | undefined) => (t && !used.has(t.id) ? (used.add(t.id), t) : null);
    return (
      pick(things.find((t) => !used.has(t.id) && t.number === position)) ??
      (isbn ? pick(things.find((t) => !used.has(t.id) && t.number == null && t.barcode?.replace(/\D/g, "") === isbn)) : null) ??
      pick(things.find((t) => !used.has(t.id) && t.number == null && norm(t.name) === norm(title)))
    );
  };

  // Titles on the household's book servers with no thing of their own: by ISBN, series + number, or title + author.
  const names = new Set([norm(info.name), norm(row.name), norm(info.name.replace(/\s*\(\d{4}\)$/, ""))]);
  const keys = info.volumes.map((x) => titleKey(x.title, info.author ? [info.author] : []));
  const onServers = await v.db
    .select({ isbn: readingSource.isbn, series: readingSource.series, position: readingSource.position, titleKey: readingSource.titleKey, server: readingServer.name })
    .from(readingSource)
    .innerJoin(readingServer, eq(readingServer.id, readingSource.serverId))
    .where(and(eq(readingSource.householdId, v.householdId), isNull(readingSource.goneSince), isNull(readingSource.itemId), isNotNull(readingSource.title)));
  const elsewhere = (position: number, isbn: string | null, key: string) =>
    [
      ...new Set(
        onServers
          .filter((s) => (isbn && s.isbn === isbn) || (s.series && s.position === position && names.has(norm(s.series))) || (info.author && surname(info.author) && s.titleKey === key))
          .map((s) => s.server),
      ),
    ];

  const news = new Set(link.news);
  return {
    ...view,
    checkedAt: found.checkedAt.toISOString(),
    volumes: info.volumes.map((x, i) => {
      const thing = thingFor(x.position, x.isbn, x.title);
      const servers = thing ? [] : elsewhere(x.position, x.isbn, keys[i]!);
      const state: SeriesVolumeState = thing ? (thing.wanted ? "wanted" : "owned") : x.released && x.released > today ? "coming" : servers.length ? "elsewhere" : "missing";
      return { ...x, state, itemId: thing?.id ?? null, servers, isNew: news.has(x.position) && !thing };
    }),
  };
}

/**
 * A thing typed in by hand matched to a volume (by number, else title) gets that volume's ISBN when it has none — so the
 * barcode look-up offers its cover and details to tap, as for a scanned book. Only an empty barcode; kept in its history.
 * For writers (the series panel opening, linking a series).
 */
export async function fillIsbns(v: Caller, view: CollectionSeriesView) {
  const byId = view.volumes.filter((x) => x.itemId && x.isbn && (x.state === "owned" || x.state === "wanted"));
  if (!byId.length) return 0;
  const empty = await v.db
    .select({ id: item.id })
    .from(item)
    .where(and(itemScope(v, { wanted: "include", gone: "include" }), inList(item.id, byId.map((x) => x.itemId!)), isNull(item.barcode)));
  for (const { id } of empty) await updateItem(v, id, { barcode: byId.find((x) => x.itemId === id)!.isbn! });
  return empty.length;
}

/** A missing volume onto the want list: a wanted thing in the collection, numbered, with its ISBN. */
export async function wantVolume(v: Caller, filesKey: string, collectionId: string, position: number) {
  const view = await collectionSeries(v, filesKey, collectionId);
  const volume = view.volumes.find((x) => x.position === position);
  if (!volume) throw new HTTPException(404, { message: "That volume isn't in the series" });
  if (volume.itemId) return { itemId: volume.itemId };
  const created = await createItem(
    v,
    itemInput.parse({
      name: volume.title,
      ...(view.author ? { brand: view.author } : {}),
      ...(volume.isbn ? { barcode: volume.isbn } : {}),
      collectionId,
      collectionNumber: volume.position,
      ...(volume.label ? { collectionLabel: volume.label } : {}),
      wanted: true,
    }),
  );
  await seen(v, collectionId, [position]);
  return { itemId: created.id };
}

/** Puts new volumes aside: out of the bell (they stay in the list). */
export async function seen(v: Caller, collectionId: string, positions?: number[]) {
  const row = await collectionRow(v, collectionId);
  if (!row.series) return;
  const drop = new Set(positions ?? row.series.news);
  await v.db.update(collection).set({ series: { ...row.series, news: row.series.news.filter((p) => !drop.has(p)) } }).where(eq(collection.id, row.id));
}

/**
 * The daily look at followed series: each asked again (unless asked within the day); volumes out now that weren't
 * before go into its news. A catalog that fails is tried again tomorrow.
 */
export async function followSeries(deps: Deps, filesKey: string, today: (householdId: string) => Promise<string>) {
  const rows = await deps.db.select().from(collection).where(and(isNull(collection.deletedAt), isNotNull(collection.series)));
  let added = 0;
  for (const row of rows) {
    const link = row.series;
    if (!link?.followed) continue;
    const found = await seriesFor(deps, filesKey, link.source, link.id, FOLLOW_FRESH_MS).catch(() => null);
    if (!found) continue;
    const out = outBy(found.info, await today(row.householdId));
    const known = new Set(link.known);
    const fresh = out.filter((p) => !known.has(p));
    if (!fresh.length) continue;
    added += fresh.length;
    await deps.db
      .update(collection)
      .set({ series: { ...link, name: found.info.name, known: [...known, ...fresh].sort((a, b) => a - b), news: [...new Set([...link.news, ...fresh])].sort((a, b) => a - b) } })
      .where(eq(collection.id, row.id));
  }
  return { added };
}

/** For the bell: followed series with volumes out since, not yet wanted, owned or put aside. */
export async function seriesNews(v: Caller) {
  const rows = await v.db.select({ id: collection.id, name: collection.name, series: collection.series }).from(collection).where(and(eq(collection.householdId, v.householdId), isNull(collection.deletedAt), isNotNull(collection.series)));
  const withNews = rows.filter((r) => r.series?.followed && r.series.news.length);
  if (!withNews.length) return [];
  const numbered = await v.db
    .select({ collectionId: item.collectionId, number: item.collectionNumber })
    .from(item)
    .where(and(itemScope(v, { wanted: "include", gone: "include" }), inList(item.collectionId, withNews.map((r) => r.id)), isNotNull(item.collectionNumber)));
  return withNews.flatMap((r) => {
    const have = new Set(numbered.filter((n) => n.collectionId === r.id).map((n) => n.number));
    const open = r.series!.news.filter((p) => !have.has(p));
    return open.length ? [{ collectionId: r.id, name: r.name, positions: open }] : [];
  });
}

export function seriesFollowJob(deps: Deps, filesKey: string) {
  return async () => {
    await followSeries(deps, filesKey, async (householdId) => todayFor(await householdLocale(deps.db, householdId)));
  };
}
