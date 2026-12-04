/**
 * The household's e-book, comic and audiobook servers (help: guide/reading#your-book-servers): Calibre, Kavita, Komga,
 * Calibre-Web (and Calibre-Web-Automated), BookLore or any OPDS feed. Their catalogs come in as `reading_source` rows,
 * matched to the household's book things (lib/reading-match.ts), so a book's page says "Also on Kavita (EPUB)" with
 * Open in Kavita, and scanning an ISBN says when it's already there.
 *
 * - Connecting is for writers with a real sign-in. The sign-in (a key, or a user name and password) is sealed with the
 *   household key and never shown again, used through no API key or MCP. The address may be on the server's own
 *   network only when whoever runs this Ferret (the server admin) connected it, as with Paperless and webhooks.
 * - Ferret only reads the catalog (lib/reading-kinds.ts); it never follows download links or keeps covers.
 * - Synced by a job (`READING_SYNC_JOB`): at once on connecting, every few hours, and on Sync now. A title gone from
 *   the server is marked so (`goneSince`), cleared if it comes back, and dropped after 30 days. Failures are the
 *   household's server, not an outside service of this one's, so they go on the server row — Settings shows the last
 *   error, the bell says so after a day — like Paperless's.
 * - No history lines or webhooks per title: one `library.synced` when a sync brought new titles in.
 */
import type { ItemReadingSources, ReadingServerInput, ReadingServerKind, ReadingServerSummary, ReadingSourceFound, ReadingSourceView } from "@ferret/shared";
import { and, asc, count, eq, gt, isNotNull, isNull, like, lt, lte, ne, or, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { collection, item, itemReader, readingProgress, readingServer, readingServerPerson, readingSource } from "../db/schema";
import { type Deps, type JobHandler, ReadingServerError } from "../ports";
import type { FileStore } from "./files";
import { refreshFullText } from "./fulltext";
import { type Caller, itemScope, logActivity, notFound } from "./inventory";
import { localHostName } from "./notifications";
import { bookCondition } from "./reading";
import { householdLocale } from "./household-time";
import { setReading } from "./reading";
import { KIND_NAMES, kindClient, PROGRESS_KINDS, personClient, type SignIn, type SourceIn } from "./reading-kinds";
import { type BookThing, bookIndex, matchSource, titleKey, titleWords } from "./reading-match";
import { isServerAdmin } from "./server-admin";
import { inList } from "./sql";
import { emitEvent } from "./webhooks";

export const READING_SYNC_JOB = "reading.sync";
/** One person's progress on one server (`{serverId, userId}`). */
export const READING_PROGRESS_JOB = "reading.progress";
/** The Reading screen opened: progress read again if older than this. */
const FRESH_MS = 15 * 60 * 1000;
/** How often each server's catalog is read again. */
export const SYNC_EVERY_MS = 4 * 60 * 60 * 1000;
/** A sync reads at most this many pages (a huge library finishes over the next runs' first pages: newest first). */
const MAX_PAGES = 400;
/** Gone from the server this long: the source is dropped. */
const GONE_MS = 30 * 24 * 60 * 60 * 1000;
/** Syncing failing this long without a success → the bell. */
export const FAILING_MS = 24 * 60 * 60 * 1000;

type Row = typeof readingServer.$inferSelect;
type SourceRow = typeof readingSource.$inferSelect;
type Manager = Caller & { files: FileStore };

const signInLabel = (serverId: string) => `reading-server:${serverId}:sign-in`;
const personLabel = (serverId: string, userId: string) => `reading-server:${serverId}:person:${userId}`;
type PersonRow = typeof readingServerPerson.$inferSelect;
const cleanUrl = (url: string) => url.trim().replace(/\/+$/, "");
const KEYED: ReadingServerKind[] = ["kavita", "audiobookshelf"];

function available(deps: Pick<Deps, "readingServers">) {
  if (!deps.readingServers) throw new HTTPException(409, { message: "This server can't connect to reading servers" });
  return deps.readingServers;
}

/** The server's own words when it refused, as a 400 a person can act on. */
const refused = (err: unknown) => (err instanceof ReadingServerError ? new HTTPException(400, { message: err.message }) : err);

async function serverRow(v: Pick<Caller, "db" | "householdId">, id: string) {
  const [row] = await v.db.select().from(readingServer).where(and(eq(readingServer.id, id), eq(readingServer.householdId, v.householdId)));
  if (!row) throw notFound("Reading server");
  return row;
}

async function signInOf(files: FileStore, row: Row): Promise<SignIn> {
  if (!row.signInSealed) return {};
  return JSON.parse(await files.open(row.householdId, signInLabel(row.id), row.signInSealed)) as SignIn;
}

/** Where a source opens on its server, or null. */
/**
 * Where to continue a copy: Kavita's reader for that chapter (its own routes: book / pdf / manga, which open at the
 * person's saved place), else the copy's page on its server (Audiobookshelf's has the play button).
 */
export function continueUrl(server: Pick<Row, "url" | "kind">, source: { openPath: string | null; externalId: string; seriesExternalId: string | null; format: string }) {
  const page = sourceUrl(server, source.openPath);
  if (!page) return null;
  if (server.kind === "kavita" && source.seriesExternalId && /\/series\/[^/]+$/.test(page)) {
    const reader = source.format === "ebook" ? "book" : source.format === "pdf" ? "pdf" : "manga";
    return `${page}/${reader}/${encodeURIComponent(source.externalId)}`;
  }
  return page;
}

export function sourceUrl(server: Pick<Row, "url">, openPath: string | null) {
  if (!openPath) return null;
  if (/^https?:\/\//i.test(openPath)) return openPath;
  return openPath.startsWith("#") ? `${cleanUrl(server.url)}/${openPath}` : `${cleanUrl(server.url)}/${openPath.replace(/^\//, "")}`;
}

function summary(row: Row, signIn: SignIn, linked: number, mine: PersonRow | null = null): ReadingServerSummary {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    url: row.url,
    host: new URL(row.url).host,
    signIn: signIn.key ? { kind: "key" } : signIn.username ? { kind: "password", username: signIn.username } : { kind: "none" },
    version: row.version,
    titles: row.titles,
    linked,
    toCheck: row.toCheck,
    lastSyncAt: row.lastSyncAt?.toISOString() ?? null,
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
    progress: PROGRESS_KINDS.includes(row.kind),
    mine: mine ? { user: mine.remoteUser, lastSyncAt: mine.lastSyncAt?.toISOString() ?? null, lastError: mine.lastError } : null,
  };
}

export async function listReadingServers(v: Caller & { files: FileStore }): Promise<ReadingServerSummary[]> {
  const rows = await v.db.select().from(readingServer).where(eq(readingServer.householdId, v.householdId)).orderBy(asc(readingServer.createdAt));
  const linked = new Map(
    (
      await v.db
        .select({ serverId: readingSource.serverId, n: count() })
        .from(readingSource)
        .where(and(eq(readingSource.householdId, v.householdId), isNotNull(readingSource.itemId)))
        .groupBy(readingSource.serverId)
    ).map((r) => [r.serverId, r.n]),
  );
  const mine = new Map(
    (await v.db.select().from(readingServerPerson).where(and(eq(readingServerPerson.householdId, v.householdId), eq(readingServerPerson.userId, v.userId)))).map((p) => [p.serverId, p]),
  );
  return Promise.all(rows.map(async (r) => summary(r, await signInOf(v.files, r), linked.get(r.id) ?? 0, mine.get(r.id) ?? null)));
}

/** The sign-in a kind needs, from what was typed (or what was saved, on a change). */
function signInFrom(input: ReadingServerInput, saved: SignIn | null): SignIn {
  if (input.key) return { key: input.key };
  if (input.username) return { username: input.username, password: input.password ?? (saved?.username === input.username ? saved.password : undefined) ?? "" };
  if (saved && (saved.key || saved.username)) return saved;
  if (KEYED.includes(input.kind)) throw new HTTPException(400, { message: `Paste ${KIND_NAMES[input.kind]}'s API key` });
  return {};
}

/**
 * Connects a server (or changes one: `id`): checks it first, so a mistake is said now rather than at the first sync
 * ("Kavita refused the key"), then syncs its catalog in the background.
 */
export async function saveReadingServer(v: Manager, input: ReadingServerInput, id?: string) {
  const transport = available(v.deps);
  const existing = id ? await serverRow(v, id) : null;
  const url = cleanUrl(input.url);
  const signIn = signInFrom(input, existing ? await signInOf(v.files, existing) : null);
  const admin = await isServerAdmin(v.db, v.userId);
  // A change by someone else keeps the address's standing only if the address stays the same.
  const allowLocal = admin || Boolean(existing?.allowLocal && cleanUrl(existing.url) === url);
  if (!allowLocal && localHostName(new URL(url).host)) {
    throw new HTTPException(403, { message: "Only whoever runs this Ferret can connect it to an address on its own network" });
  }
  let check: { version: string | null; count: number };
  try {
    check = await kindClient(transport, { kind: input.kind, url, allowLocal }, signIn).check();
  } catch (err) {
    throw refused(err);
  }
  const serverId = existing?.id ?? crypto.randomUUID();
  const values = {
    kind: input.kind,
    name: input.name ?? existing?.name ?? KIND_NAMES[input.kind],
    url,
    signInSealed: signIn.key || signIn.username ? await v.files.seal(v.householdId, signInLabel(serverId), JSON.stringify(signIn)) : null,
    allowLocal,
    version: check.version,
    lastError: null,
    failingSince: null,
  };
  if (existing) {
    await v.db.update(readingServer).set(values).where(eq(readingServer.id, existing.id));
  } else {
    await v.db.insert(readingServer).values({ id: serverId, householdId: v.householdId, ...values, createdBy: v.userId });
    await logActivity(v, "reading-server.connect", v.householdId, `Connected ${values.name} at ${new URL(url).host}`);
  }
  await v.deps.jobs?.enqueue(READING_SYNC_JOB, { serverId });
  return { ...summary((await serverRow(v, serverId))!, signIn, 0), checked: check.count };
}

/** Disconnects: the sign-in and the titles go. Things keep their reading. */
export async function removeReadingServer(v: Caller, id: string) {
  const row = await serverRow(v, id);
  await v.db.delete(readingServer).where(eq(readingServer.id, row.id));
  await logActivity(v, "reading-server.disconnect", v.householdId, `Disconnected ${row.name}`);
}

/** The household's book things as matching sees them (not gone; wanted ones too). */
async function bookThings(db: Deps["db"], householdId: string): Promise<BookThing[]> {
  return db
    .select({ id: item.id, name: item.name, brand: item.brand, barcode: item.barcode, collection: collection.name, collectionNumber: item.collectionNumber })
    .from(item)
    .leftJoin(collection, eq(collection.id, item.collectionId))
    .where(and(eq(item.householdId, householdId), isNull(item.deletedAt), isNull(item.disposition), bookCondition));
}

/**
 * Links the household's unlinked titles that match a book thing, and counts the ones that might (to check). Run after
 * each sync, and when a book thing's page asks for its copies (a paperback added today finds its EPUB at once).
 */
export async function matchUnlinked(db: Deps["db"], householdId: string, only?: { serverId?: string; titles?: string[] }) {
  const index = bookIndex(await bookThings(db, householdId));
  const unlinked = await db
    .select()
    .from(readingSource)
    .where(
      and(
        eq(readingSource.householdId, householdId),
        isNull(readingSource.itemId),
        isNull(readingSource.goneSince),
        only?.serverId ? eq(readingSource.serverId, only.serverId) : undefined,
      ),
    );
  let linked = 0;
  const toCheck = new Map<string, number>();
  for (const s of unlinked) {
    if (only?.titles && !only.titles.includes(titleWords(s.title))) continue;
    const m = matchSource(s, index);
    if (m && "itemId" in m) {
      await db.update(readingSource).set({ itemId: m.itemId, matchedBy: m.by }).where(eq(readingSource.id, s.id));
      await refreshFullText(db, m.itemId); // "e-book on Kavita" in its words
      linked++;
    } else if (m) toCheck.set(s.serverId, (toCheck.get(s.serverId) ?? 0) + 1);
  }
  return { linked, toCheck };
}

/** One server's sync: every page of its catalog (newest first), then gone titles marked and matching run. */
export async function syncReadingServer(deps: Pick<Deps, "db" | "readingServers" | "webhooks" | "jobs">, files: FileStore, serverId: string, now = new Date()) {
  const transport = deps.readingServers;
  const [row] = await deps.db.select().from(readingServer).where(eq(readingServer.id, serverId));
  if (!transport || !row) return { added: 0, linked: 0 };
  let added = 0;
  let seen = 0;
  try {
    const client = kindClient(transport, row, await signInOf(files, row));
    const check = await client.check();
    let cursor: string | null = null;
    let complete = false;
    for (let page = 0; page < MAX_PAGES; page++) {
      const { sources, next }: { sources: SourceIn[]; next: string | null } = await client.catalog(cursor);
      added += await storeSources(deps.db, row, sources, now);
      seen += sources.length;
      if (!next || next === cursor) {
        complete = true;
        break;
      }
      cursor = next;
    }
    if (complete) {
      // Not listed this time: gone from the server (back if it returns); long gone, dropped.
      await deps.db
        .update(readingSource)
        .set({ goneSince: now })
        .where(and(eq(readingSource.serverId, row.id), lt(readingSource.lastSeenAt, now), isNull(readingSource.goneSince)));
      await deps.db.delete(readingSource).where(and(eq(readingSource.serverId, row.id), lte(readingSource.goneSince, new Date(now.getTime() - GONE_MS))));
    }
    const { linked, toCheck } = await matchUnlinked(deps.db, row.householdId);
    await deps.db
      .update(readingServer)
      .set({ version: check.version, titles: complete ? seen : Math.max(seen, row.titles ?? 0), toCheck: toCheck.get(row.id) ?? 0, lastSyncAt: now, lastError: null, failingSince: null })
      .where(eq(readingServer.id, row.id));
    if (added) {
      await emitEvent({ db: deps.db, deps: deps as Deps, householdId: row.householdId }, "library.synced", () => ({
        server: { id: row.id, name: row.name, kind: row.kind },
        titles: seen,
        added,
        linked,
        toCheck: toCheck.get(row.id) ?? 0,
      }));
    }
    return { added, linked };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await deps.db
      .update(readingServer)
      .set({ lastError: message.slice(0, 300), failingSince: row.failingSince ?? now })
      .where(eq(readingServer.id, row.id));
    if (!(err instanceof ReadingServerError)) throw err;
    return { added, linked: 0 };
  }
}

/** A page of titles: new ones added, known ones updated and marked seen. Returns how many were new. */
async function storeSources(db: Deps["db"], row: Row, sources: SourceIn[], now: Date) {
  if (!sources.length) return 0;
  const unique = [...new Map(sources.map((s) => [s.externalId, s])).values()];
  const known = new Map(
    (
      await db
        .select({ id: readingSource.id, externalId: readingSource.externalId })
        .from(readingSource)
        .where(and(eq(readingSource.serverId, row.id), inList(readingSource.externalId, unique.map((s) => s.externalId))))
    ).map((r) => [r.externalId, r.id]),
  );
  let added = 0;
  for (const s of unique) {
    const values = {
      format: s.format,
      title: s.title.slice(0, 500),
      authors: s.authors.slice(0, 10),
      isbn: s.isbn,
      series: s.series?.slice(0, 300) ?? null,
      position: s.position,
      openPath: s.openPath,
      seriesExternalId: s.seriesExternalId ?? null,
      titleKey: titleKey(s.title, s.authors),
      lastSeenAt: now,
      goneSince: null,
    };
    const id = known.get(s.externalId);
    if (id) await db.update(readingSource).set(values).where(eq(readingSource.id, id));
    else {
      await db.insert(readingSource).values({ householdId: row.householdId, serverId: row.id, externalId: s.externalId, ...values }).onConflictDoNothing();
      added++;
    }
  }
  return added;
}

export function readingSyncJob(deps: Deps, files: FileStore): JobHandler {
  return async (payload) => {
    const serverId = (payload as { serverId?: string }).serverId;
    if (serverId) await syncReadingServer(deps, files, serverId);
  };
}

/** Servers not synced for a few hours, for the hourly timer. */
export async function serversToSync(db: Deps["db"], now = Date.now()) {
  const rows = await db.select({ id: readingServer.id, lastSyncAt: readingServer.lastSyncAt }).from(readingServer);
  return rows.filter((r) => !r.lastSyncAt || now - r.lastSyncAt.getTime() >= SYNC_EVERY_MS - 5 * 60 * 1000).map((r) => r.id);
}

/** For the bell: a server that has failed for a day. */
export async function readingServerTrouble(v: Pick<Caller, "db" | "householdId">, now = Date.now()) {
  const rows = await v.db.select().from(readingServer).where(and(eq(readingServer.householdId, v.householdId), isNotNull(readingServer.failingSince)));
  return rows.filter((r) => now - r.failingSince!.getTime() >= FAILING_MS).map((r) => ({ name: r.name, error: r.lastError ?? `${r.name} couldn't be reached` }));
}

async function views(v: Pick<Caller, "db" | "householdId">, rows: SourceRow[]): Promise<ReadingSourceView[]> {
  if (!rows.length) return [];
  const servers = new Map(
    (await v.db.select().from(readingServer).where(and(eq(readingServer.householdId, v.householdId), inList(readingServer.id, [...new Set(rows.map((r) => r.serverId))])))).map((s) => [s.id, s]),
  );
  return rows.flatMap((r) => {
    const s = servers.get(r.serverId);
    if (!s) return [];
    return [
      {
        id: r.id,
        serverId: s.id,
        server: s.name,
        kind: s.kind,
        format: r.format,
        title: r.title,
        authors: r.authors,
        series: r.series,
        position: r.position,
        url: sourceUrl(s, r.openPath),
        goneSince: r.goneSince?.toISOString() ?? null,
        matchedBy: r.matchedBy,
      },
    ];
  });
}

/** A book thing's copies on the household's servers, and titles that might be it (same title, not refused). */
export async function itemReadingSources(v: Caller, itemId: string): Promise<ItemReadingSources> {
  const [thing] = await v.db.select().from(item).where(and(eq(item.id, itemId), itemScope(v, { gone: "include", wanted: "include" })));
  if (!thing) throw notFound("Item");
  const words = titleWords(thing.name);
  // A book added since the last sync finds its copies now.
  if (words) await matchUnlinked(v.db, v.householdId, { titles: [words] });
  const linked = await v.db.select().from(readingSource).where(and(eq(readingSource.householdId, v.householdId), eq(readingSource.itemId, itemId)));
  const maybe = words
    ? (
        await v.db
          .select()
          .from(readingSource)
          .where(
            and(
              eq(readingSource.householdId, v.householdId),
              isNull(readingSource.itemId),
              isNull(readingSource.goneSince),
              // "frankenstein|…": the key starts with the title's words (an index range, not a scan).
              gt(readingSource.titleKey, `${words}|`),
              lt(readingSource.titleKey, `${words}}`),
            ),
          )
          .limit(10)
      ).filter((s) => !s.refused.includes(itemId))
    : [];
  return { linked: await views(v, linked), maybe: await views(v, maybe) };
}

/** "This is it": a title linked to a book thing by a person. */
export async function linkSource(v: Caller, sourceId: string, itemId: string) {
  const [thing] = await v.db.select({ id: item.id }).from(item).where(and(eq(item.id, itemId), itemScope(v, { gone: "include", wanted: "include" })));
  if (!thing) throw notFound("Item");
  const [source] = await v.db.select().from(readingSource).where(and(eq(readingSource.id, sourceId), eq(readingSource.householdId, v.householdId)));
  if (!source) throw notFound("Title");
  await v.db
    .update(readingSource)
    .set({ itemId, matchedBy: "tap", refused: source.refused.filter((r) => r !== itemId) })
    .where(eq(readingSource.id, sourceId));
  await refreshFullText(v.db, itemId);
  return itemReadingSources(v, itemId);
}

/** "Not this book": unlinked, and never linked to that thing again (or "not it" for a maybe). */
export async function refuseSource(v: Caller, sourceId: string, itemId: string) {
  const [source] = await v.db.select().from(readingSource).where(and(eq(readingSource.id, sourceId), eq(readingSource.householdId, v.householdId)));
  if (!source) throw notFound("Title");
  await v.db
    .update(readingSource)
    .set({ itemId: source.itemId === itemId ? null : source.itemId, matchedBy: source.itemId === itemId ? null : source.matchedBy, refused: [...new Set([...source.refused, itemId])] })
    .where(eq(readingSource.id, sourceId));
  await refreshFullText(v.db, itemId);
  return itemReadingSources(v, itemId);
}

/**
 * "Find it on your book servers": the household's titles whose title or author has every word searched for (an ISBN
 * finds its own), for a person to link one when matching missed it. Not ones already linked to `itemId` or gone.
 */
export async function searchSources(v: Caller, query: string, itemId?: string): Promise<ReadingSourceFound[]> {
  const digits = query.replace(/[\s-]/g, "");
  const words = /^\d{13}$/.test(digits)
    ? []
    : query
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((w) => w.length > 1 && !["the", "an", "and", "of"].includes(w))
        .slice(0, 6);
  if (!words.length && !/^\d{13}$/.test(digits)) return [];
  // LIKE's own wildcards are taken literally (words are letters and digits only, so none get here).
  const has = (w: string) => or(like(readingSource.titleKey, `%${w}%`), sql`lower(${readingSource.title}) like ${`%${w}%`}`, sql`lower(${readingSource.authors}) like ${`%${w}%`}`);
  const find = (match: ReturnType<typeof and>) =>
    v.db
      .select()
      .from(readingSource)
      .where(and(eq(readingSource.householdId, v.householdId), isNull(readingSource.goneSince), itemId ? or(isNull(readingSource.itemId), ne(readingSource.itemId, itemId)) : undefined, match))
      .orderBy(asc(readingSource.title))
      .limit(25);
  let rows = await find(words.length ? and(...words.map(has)) : eq(readingSource.isbn, digits));
  // Nothing with every word ("colour" for "The Color of Magic"): the titles with most of them, best first.
  if (!rows.length && words.length > 1) {
    const text = (r: (typeof rows)[number]) => `${r.titleKey} ${r.title.toLowerCase()} ${r.authors.join(" ").toLowerCase()}`;
    const hits = (r: (typeof rows)[number]) => words.filter((w) => text(r).includes(w)).length;
    rows = (await find(or(...words.map(has)))).sort((a, b) => hits(b) - hits(a) || a.title.localeCompare(b.title));
  }
  const others = [...new Set(rows.map((r) => r.itemId).filter((id): id is string => Boolean(id)))];
  const names = new Map(
    others.length
      ? (await v.db.select({ id: item.id, name: item.name }).from(item).where(and(inList(item.id, others), itemScope(v, { gone: "include", wanted: "include" })))).map((i) => [i.id, i.name])
      : [],
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  return (await views(v, rows)).map((s) => {
    const to = byId.get(s.id)?.itemId;
    return { ...s, linkedTo: to && names.has(to) ? { id: to, name: names.get(to)! } : null };
  });
}

/** Scanning an ISBN: the household's titles with it, linked or not ("Already on Kavita as an EPUB"). */
export async function sourcesForIsbn(v: Caller, isbn: string) {
  const digits = isbn.replace(/[\s-]/g, "");
  if (!/^\d{13}$/.test(digits)) return [];
  const rows = await v.db
    .select()
    .from(readingSource)
    .where(and(eq(readingSource.householdId, v.householdId), eq(readingSource.isbn, digits), isNull(readingSource.goneSince)))
    .limit(10);
  return views(v, rows);
}


// ── Each person's own account: progress and "mark read" (Kavita, Audiobookshelf) ──

async function personRow(db: Deps["db"], serverId: string, userId: string) {
  const [row] = await db.select().from(readingServerPerson).where(and(eq(readingServerPerson.serverId, serverId), eq(readingServerPerson.userId, userId)));
  return row ?? null;
}

async function personSignIn(files: FileStore, p: PersonRow): Promise<SignIn> {
  return JSON.parse(await files.open(p.householdId, personLabel(p.serverId, p.userId), p.signInSealed)) as SignIn;
}

/** The person's own key on a server: checked there (who it signs in as), sealed, then their progress is read. */
export async function connectMine(v: Manager, serverId: string, key: string) {
  const transport = available(v.deps);
  const row = await serverRow(v, serverId);
  const signIn = { key };
  const client = personClient(transport, row, signIn);
  if (!client) throw new HTTPException(409, { message: `Ferret can't read your progress from ${KIND_NAMES[row.kind]} yet` });
  let user: string;
  try {
    user = await client.whoAmI();
  } catch (err) {
    throw refused(err);
  }
  const values = { signInSealed: await v.files.seal(v.householdId, personLabel(row.id, v.userId), JSON.stringify(signIn)), remoteUser: user, lastError: null };
  await v.db
    .insert(readingServerPerson)
    .values({ serverId: row.id, userId: v.userId, householdId: v.householdId, ...values })
    .onConflictDoUpdate({ target: [readingServerPerson.serverId, readingServerPerson.userId], set: values });
  await v.deps.jobs?.enqueue(READING_PROGRESS_JOB, { serverId: row.id, userId: v.userId });
  return (await listReadingServers(v)).find((s) => s.id === row.id)!;
}

/** Forgets the person's own key there; what it brought into their reading stays. */
export async function forgetMine(v: Caller, serverId: string) {
  const row = await serverRow(v, serverId);
  await v.db.delete(readingServerPerson).where(and(eq(readingServerPerson.serverId, row.id), eq(readingServerPerson.userId, v.userId)));
}

/** Linked titles on a server: the ones whose progress means something in Ferret. */
const linkedOn = (db: Deps["db"], serverId: string, itemId?: string) =>
  db
    .select()
    .from(readingSource)
    .where(and(eq(readingSource.serverId, serverId), isNotNull(readingSource.itemId), isNull(readingSource.goneSince), itemId ? eq(readingSource.itemId, itemId) : undefined));

/**
 * One person's progress on one server into their own reading. Finished there → finished here (a read in that format);
 * part way → their e-book or audiobook progress (a read starts if none is open). The newer number wins: one the
 * person typed stays until the server's moves on from what it said last time (they read there since); the first time,
 * the server's wins only if it's further. Titles not linked to a book stay on the server.
 */
export async function syncProgress(deps: Deps, files: FileStore, serverId: string, userId: string, now = new Date()) {
  const [server] = await deps.db.select().from(readingServer).where(eq(readingServer.id, serverId));
  const person = await personRow(deps.db, serverId, userId);
  if (!deps.readingServers || !server || !person) return { updated: 0 };
  let updated = 0;
  try {
    const client = personClient(deps.readingServers, server, await personSignIn(files, person));
    if (!client) return { updated: 0 };
    const titles = await linkedOn(deps.db, serverId);
    if (titles.length) {
      const progress = await client.progress(titles.map((t) => ({ externalId: t.externalId, seriesExternalId: t.seriesExternalId })));
      const v: Caller = { deps, db: deps.db, householdId: server.householdId, userId, ...(await householdLocale(deps.db, server.householdId)), via: "ferret" };
      const itemIds = [...new Set(titles.map((t) => t.itemId!))];
      const statuses = new Map(
        (await deps.db.select().from(itemReader).where(and(eq(itemReader.userId, userId), inList(itemReader.itemId, itemIds)))).map((r) => [r.itemId, r.status]),
      );
      // Their progress here, by thing and format (an audiobook's is "audio", e-books' and comics' "ebook").
      const here = new Map(
        (await deps.db.select().from(readingProgress).where(and(eq(readingProgress.userId, userId), inList(readingProgress.itemId, itemIds)))).map((p) => [`${p.itemId}:${p.format}`, p]),
      );
      /** What the server said, kept to tell next time whether they've read there since. */
      const remember = (itemId: string, format: "ebook" | "audio", percent: number) =>
        deps.db
          .update(readingProgress)
          .set({ serverPercent: percent })
          .where(and(eq(readingProgress.userId, userId), eq(readingProgress.itemId, itemId), eq(readingProgress.format, format)));
      const same = (a: number | null | undefined, b: number) => a != null && Math.round(a) === Math.round(b);
      for (const t of titles) {
        const p = progress.get(t.externalId);
        if (!p) continue;
        const itemId = t.itemId!;
        const status = statuses.get(itemId) ?? "none";
        try {
          const format = t.format === "audio" ? "audio" : "ebook";
          const known = here.get(`${itemId}:${format}`);
          const target = p.finished ? 100 : p.percent;
          // Typed by hand: kept unless the server has moved since it was last read (or, never read before, is further).
          if (known?.source === "hand" && (known.serverPercent != null ? same(known.serverPercent, target) : (known.percent ?? 0) >= target)) {
            if (!same(known.serverPercent, target)) await remember(itemId, format, target);
            continue;
          }
          if (p.finished) {
            if (status === "finished") continue;
            await setReading(v, itemId, { status: "finished", format }, server.kind);
          } else {
            if (same(known?.percent, p.percent)) {
              if (known && !same(known.serverPercent, target)) await remember(itemId, format, target);
              continue;
            }
            await setReading(
              v,
              itemId,
              { format, percent: Math.round(p.percent * 10) / 10, ...(p.page != null ? { page: p.page } : {}), ...(p.seconds != null ? { seconds: p.seconds } : {}) },
              server.kind,
            );
          }
          await remember(itemId, format, target);
          updated++;
        } catch (err) {
          if (!(err instanceof HTTPException)) throw err; // a linked thing that isn't a book any more: skipped
        }
      }
    }
    await deps.db.update(readingServerPerson).set({ lastSyncAt: now, lastError: null }).where(and(eq(readingServerPerson.serverId, serverId), eq(readingServerPerson.userId, userId)));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await deps.db
      .update(readingServerPerson)
      .set({ lastError: message.slice(0, 300) })
      .where(and(eq(readingServerPerson.serverId, serverId), eq(readingServerPerson.userId, userId)));
    if (!(err instanceof ReadingServerError)) throw err;
  }
  return { updated };
}

export function readingProgressJob(deps: Deps, files: FileStore): JobHandler {
  return async (payload) => {
    const { serverId, userId } = payload as { serverId?: string; userId?: string };
    if (serverId && userId) await syncProgress(deps, files, serverId, userId);
  };
}

/** People's accounts not read for a few hours, for the hourly timer. */
export async function progressToSync(db: Deps["db"], now = Date.now()) {
  const rows = await db.select({ serverId: readingServerPerson.serverId, userId: readingServerPerson.userId, lastSyncAt: readingServerPerson.lastSyncAt }).from(readingServerPerson);
  return rows.filter((r) => !r.lastSyncAt || now - r.lastSyncAt.getTime() >= SYNC_EVERY_MS - 5 * 60 * 1000).map(({ serverId, userId }) => ({ serverId, userId }));
}

/** The Reading screen opened: the person's progress read again in the background, if it's been a while. */
export async function refreshMyProgress(v: Caller, now = Date.now()) {
  if (!v.deps.jobs || !v.deps.readingServers) return;
  const mine = await v.db.select().from(readingServerPerson).where(and(eq(readingServerPerson.householdId, v.householdId), eq(readingServerPerson.userId, v.userId)));
  for (const p of mine) {
    if (!p.lastSyncAt || now - p.lastSyncAt.getTime() >= FRESH_MS) await v.deps.jobs.enqueue(READING_PROGRESS_JOB, { serverId: p.serverId, userId: v.userId });
  }
}

/**
 * The person marked a book finished (or not started) in Ferret: marked read (or unread) for them on their servers too,
 * where it's linked and they connected their own account. A server that refuses is noted on their account, not here.
 */
export async function markOnServers(v: Caller & { files: FileStore }, itemId: string, read: boolean) {
  if (!v.deps.readingServers) return;
  const mine = await v.db.select().from(readingServerPerson).where(and(eq(readingServerPerson.householdId, v.householdId), eq(readingServerPerson.userId, v.userId)));
  for (const p of mine) {
    const [server] = await v.db.select().from(readingServer).where(eq(readingServer.id, p.serverId));
    if (!server) continue;
    const titles = await linkedOn(v.db, server.id, itemId);
    if (!titles.length) continue;
    try {
      const client = personClient(v.deps.readingServers, server, await personSignIn(v.files, p));
      for (const t of titles) await client?.markRead({ externalId: t.externalId, seriesExternalId: t.seriesExternalId }, read);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await v.db.update(readingServerPerson).set({ lastError: message.slice(0, 300) }).where(and(eq(readingServerPerson.serverId, p.serverId), eq(readingServerPerson.userId, p.userId)));
      if (!(err instanceof ReadingServerError)) throw err;
    }
  }
}
