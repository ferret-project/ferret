/**
 * What each kind of reading server answers (lib/reading-servers.ts), read into sources — the port only carries the
 * requests, so these are tested on answers recorded from real servers (test/fixtures/reading-servers).
 *
 * The catalog comes from each server's JSON API where it has one (they carry ISBNs and series; no OPDS feed does), and
 * from OPDS 1.2 where it doesn't:
 * - **calibre** (its content server): `/ajax/search` + `/ajax/books`.
 * - **kavita**: its API with the user's key (`x-api-key`): series, then each series' volumes and chapters.
 * - **komga**: `/api/v1/books` with an API key or a username and password.
 * - **audiobookshelf**: its API with a user's API key (Bearer): each book library's items, a page at a time.
 * - **calibre-web**, **calibre-web-automated**, **booklore**, **opds**: OPDS with HTTP Basic; Calibre-Web's books are
 *   all in `/opds/new`, another feed's are found through its navigation and paged with `next`.
 * Download links are never followed: Ferret reads the catalog, never the files.
 */
import type { ReadingServerKind } from "@ferret/shared";
import { isBookBarcode } from "@ferret/shared/utils";
import { type ReadingServerAnswer, ReadingServerError, type ReadingServers, type ReadingServerTarget } from "../ports";
import { childNamed, childrenNamed, localName, parseXml, type XmlElement } from "./xml";

/** A key, or a username and password. */
export interface SignIn {
  key?: string;
  username?: string;
  password?: string;
}

/** A title as a server lists it. */
export interface SourceIn {
  externalId: string;
  /** Its series' id, where the server reads and marks by series (Kavita). */
  seriesExternalId?: string | null;
  format: "ebook" | "comic" | "audio" | "pdf";
  title: string;
  authors: string[];
  isbn: string | null;
  series: string | null;
  position: number | null;
  /** Its page on the server, from the server's address; null when there's none to open. */
  openPath: string | null;
}

export interface ServerCheck {
  version: string | null;
  /** Titles (or, for Kavita, series) the account can see. */
  count: number;
}

export interface KindClient {
  check(): Promise<ServerCheck>;
  /** One page of the catalog, from `cursor` (null: the start); `next` is null at the end. */
  catalog(cursor: string | null): Promise<{ sources: SourceIn[]; next: string | null }>;
}

export const KIND_NAMES: Record<ReadingServerKind, string> = {
  calibre: "Calibre",
  kavita: "Kavita",
  komga: "Komga",
  audiobookshelf: "Audiobookshelf",
  "calibre-web": "Calibre-Web",
  "calibre-web-automated": "Calibre-Web-Automated",
  booklore: "BookLore",
  opds: "the OPDS feed",
};

const JSON_MAX = 16 * 1024 * 1024;

/** The ISBN-13 a book's identifier holds ("urn:isbn:978…", "978-0-14…"), or null; ISBN-10s are made 13. */
export function cleanIsbn(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/^urn:isbn:/i, "").replace(/[\s-]/g, "").toUpperCase();
  if (isBookBarcode(digits)) return digits;
  if (/^\d{9}[\dX]$/.test(digits)) {
    const core = `978${digits.slice(0, 9)}`;
    const sum = [...core].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
    return `${core}${(10 - (sum % 10)) % 10}`;
  }
  return null;
}

/** A file's kind from its extension or type: epub/mobi/azw → ebook, pdf, cbz/cbr/cb7 → comic, audio. */
export function formatOf(hint: string): SourceIn["format"] | null {
  const h = hint.toLowerCase();
  if (/(^|[./+-])(epub|mobi|azw3?|kepub|fb2)\b|epub\+zip|x-mobipocket/.test(h)) return "ebook";
  if (/(^|[./])pdf\b/.test(h)) return "pdf";
  if (/(^|[./-])(cbz|cbr|cb7|cbt)\b|comicbook|x-cbz|x-cbr|divina/.test(h)) return "comic";
  if (/^audio\/|(^|[./])(m4b|mp3|m4a|ogg|opus|flac)\b/.test(h)) return "audio";
  return null;
}

class Talker {
  constructor(
    readonly transport: ReadingServers,
    readonly target: ReadingServerTarget,
    readonly kind: ReadingServerKind,
    readonly headers: Record<string, string>,
  ) {}

  get name() {
    return KIND_NAMES[this.kind];
  }

  async call(path: string, opts: { method?: "GET" | "POST" | "PATCH"; body?: string; headers?: Record<string, string> } = {}): Promise<ReadingServerAnswer> {
    const answer = await this.transport.request(this.target, {
      method: opts.method ?? "GET",
      path,
      headers: { ...this.headers, ...opts.headers },
      ...(opts.body !== undefined ? { body: opts.body } : {}),
      maxBytes: JSON_MAX,
    });
    const s = answer.status;
    if (s >= 300 && s < 400) {
      const to = answer.headers.location;
      throw new ReadingServerError(`${this.name}'s address redirects${to ? ` to ${String(to).split("?")[0]}` : ""} — use that address instead`, s);
    }
    if (s === 401 || s === 403) throw new ReadingServerError(`${this.name} refused the sign-in — check the ${this.headers["x-api-key"] || this.headers["X-API-Key"] || this.headers.Authorization?.startsWith("Bearer") ? "key" : "user name and password"}`, s);
    if (s === 404) throw new ReadingServerError(`${this.name} doesn't have that — is the address ${this.name}'s own?`, s);
    if (s >= 400) throw new ReadingServerError(`${this.name} answered ${s}`, s);
    return answer;
  }

  async json<T>(path: string, opts?: Parameters<Talker["call"]>[1]): Promise<{ data: T; headers: Record<string, string> }> {
    const answer = await this.call(path, opts);
    try {
      return { data: JSON.parse(new TextDecoder().decode(answer.body)) as T, headers: answer.headers };
    } catch {
      throw new ReadingServerError(`That address didn't answer like ${this.name} (is it ${this.name}'s own address?)`);
    }
  }

  unlike(): never {
    throw new ReadingServerError(`That address didn't answer like ${this.name} (is it ${this.name}'s own address?)`);
  }
}

/** HTTP Basic, UTF-8 (a username and password), or nothing. */
function basic(s: SignIn): Record<string, string> {
  if (!s.username) return {};
  const bytes = new TextEncoder().encode(`${s.username}:${s.password ?? ""}`);
  return { Authorization: `Basic ${btoa(String.fromCharCode(...bytes))}` };
}
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

// ── Calibre's content server ───────────────────────────────────────────────

function calibre(t: Talker): KindClient {
  let library: string | null = null;
  const lib = async () => {
    if (library) return library;
    const { data } = await t.json<{ default_library?: unknown; library_map?: Record<string, string> }>("ajax/library-info");
    library = str(data.default_library) || Object.keys(data.library_map ?? {})[0] || t.unlike();
    return library;
  };
  const PAGE = 100;
  const firstPage = (l: string) => `ajax/search/${encodeURIComponent(l)}?num=${PAGE}&offset=0&sort=timestamp&sort_order=desc`;
  return {
    async check() {
      const answer = await t.call("ajax/library-info");
      const version = /calibre\s+([\d.]+)/i.exec(answer.headers.server ?? "")?.[1] ?? null;
      // The catalog's first page: proves it can be read, and says how many.
      const { data } = await t.json<{ total_num?: unknown }>(firstPage(await lib()));
      return { version, count: num(data.total_num) ?? t.unlike() };
    },
    async catalog(cursor) {
      const l = encodeURIComponent(await lib());
      const offset = Number(cursor ?? 0) || 0;
      const { data: page } = await t.json<{ book_ids?: number[]; total_num?: number }>(`ajax/search/${l}?num=${PAGE}&offset=${offset}&sort=timestamp&sort_order=desc`);
      const ids = Array.isArray(page.book_ids) ? page.book_ids : t.unlike();
      if (!ids.length) return { sources: [], next: null };
      const { data: books } = await t.json<Record<string, Record<string, unknown> | null>>(`ajax/books/${l}?ids=${ids.join(",")}`);
      const sources: SourceIn[] = [];
      for (const id of ids) {
        const b = books[String(id)];
        if (!b) continue;
        const formats = Array.isArray(b.formats) ? (b.formats as string[]) : [];
        const format = formats.map(formatOf).find(Boolean) ?? "ebook";
        const identifiers = (b.identifiers ?? {}) as Record<string, string>;
        sources.push({
          externalId: String(id),
          format,
          title: str(b.title) || "Untitled",
          authors: Array.isArray(b.authors) ? (b.authors as unknown[]).map(str).filter(Boolean) : [],
          isbn: cleanIsbn(identifiers.isbn),
          series: str(b.series) || null,
          position: b.series ? num(b.series_index) : null,
          openPath: `#book_id=${id}&library_id=${l}&panel=book_details`,
        });
      }
      const total = num(page.total_num) ?? 0;
      return { sources, next: offset + ids.length < total ? String(offset + ids.length) : null };
    },
  };
}

// ── Kavita ──────────────────────────────────────────────────────────────────

/** Kavita's "no number" (a loose book or a special). */
const KAVITA_NONE = -100000;
/** The oldest Kavita whose API this was written against (x-api-key on every call came in 0.8). */
const KAVITA_FROM = [0, 8];

interface KavitaSeries {
  id: number;
  name: string;
  libraryId: number;
}
interface KavitaChapter {
  id: number;
  isbn?: string;
  titleName?: string;
  title?: string;
  minNumber?: number;
  isSpecial?: boolean;
  files?: { extension?: string; filePath?: string }[];
  writers?: { name?: string }[];
}
interface KavitaVolume {
  minNumber?: number;
  name?: string;
  chapters?: KavitaChapter[];
}

function kavita(t: Talker): KindClient {
  const PAGE = 100;
  const series = async (page: number, size: number) => {
    const { data, headers } = await t.json<KavitaSeries[]>(`api/Series/all-v2?PageNumber=${page}&PageSize=${size}`, { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } });
    if (!Array.isArray(data)) t.unlike();
    let paging: { totalItems?: number; totalPages?: number } = {};
    try {
      paging = JSON.parse(headers.pagination ?? "{}");
    } catch {
      // no paging header: one page
    }
    return { data, totalItems: paging.totalItems ?? data.length, totalPages: paging.totalPages ?? 1 };
  };
  return {
    async check() {
      const { data: info } = await t.json<{ kavitaVersion?: string }>("api/Server/server-info-slim");
      const version = str(info.kavitaVersion) || t.unlike();
      const [major = 0, minor = 0] = version.split(".").map(Number);
      if (major < KAVITA_FROM[0]! || (major === KAVITA_FROM[0] && minor < KAVITA_FROM[1]!)) {
        throw new ReadingServerError(`Ferret works with Kavita ${KAVITA_FROM.join(".")} and newer; this one is ${version} — update Kavita`);
      }
      return { version, count: (await series(1, PAGE)).totalItems };
    },
    async catalog(cursor) {
      const page = Number(cursor ?? 1) || 1;
      const { data, totalPages } = await series(page, PAGE);
      const sources: SourceIn[] = [];
      for (const s of data) {
        const { data: volumes } = await t.json<KavitaVolume[]>(`api/Series/volumes?seriesId=${s.id}`);
        if (!Array.isArray(volumes)) continue;
        for (const v of volumes) {
          for (const c of v.chapters ?? []) {
            const file = c.files?.[0];
            const format = formatOf(file?.extension ?? file?.filePath ?? "") ?? "ebook";
            const n = c.minNumber !== undefined && c.minNumber > KAVITA_NONE ? c.minNumber : v.minNumber !== undefined && v.minNumber > KAVITA_NONE ? v.minNumber : null;
            const own = str(c.titleName) || str(c.title);
            sources.push({
              externalId: String(c.id),
              seriesExternalId: String(s.id),
              format,
              // A numbered issue or volume is the series' "#n"; a loose book is the series itself.
              title: n === null ? s.name : own && own !== String(n) && own !== s.name ? own : `${s.name} #${n}`,
              authors: [...new Set((c.writers ?? []).map((w) => str(w.name)).filter(Boolean))],
              isbn: cleanIsbn(c.isbn),
              series: n === null ? null : s.name,
              position: n,
              openPath: `library/${s.libraryId}/series/${s.id}`,
            });
          }
        }
      }
      return { sources, next: page < totalPages ? String(page + 1) : null };
    },
  };
}

// ── Komga ───────────────────────────────────────────────────────────────────

interface KomgaBook {
  id: string;
  seriesTitle?: string;
  oneshot?: boolean;
  name?: string;
  media?: { mediaType?: string };
  metadata?: { title?: string; isbn?: string; numberSort?: number; number?: string; authors?: { name?: string; role?: string }[] };
}

function komga(t: Talker): KindClient {
  const PAGE = 100;
  return {
    async check() {
      let version: string | null = null;
      try {
        // Only for admins on some setups: the version, when it's given.
        const { data } = await t.json<{ build?: { version?: string } }>("actuator/info");
        version = str(data.build?.version) || null;
      } catch {
        // not given to this account
      }
      const { data } = await t.json<{ totalElements?: number }>(`api/v1/books?page=0&size=${PAGE}&sort=createdDate,desc`);
      return { version, count: num(data.totalElements) ?? t.unlike() };
    },
    async catalog(cursor) {
      const page = Number(cursor ?? 0) || 0;
      const { data } = await t.json<{ content?: KomgaBook[]; last?: boolean }>(`api/v1/books?page=${page}&size=${PAGE}&sort=createdDate,desc`);
      if (!Array.isArray(data.content)) t.unlike();
      const sources = data.content.map((b): SourceIn => {
        const m = b.metadata ?? {};
        const writers = (m.authors ?? []).filter((a) => !a.role || a.role === "writer" || a.role === "author");
        const inSeries = !b.oneshot && str(b.seriesTitle) !== "" && str(b.seriesTitle) !== str(m.title);
        return {
          externalId: b.id,
          format: formatOf(b.media?.mediaType ?? "") ?? "comic",
          title: str(m.title) || str(b.name) || "Untitled",
          authors: [...new Set((writers.length ? writers : (m.authors ?? [])).map((a) => str(a.name)).filter(Boolean))],
          isbn: cleanIsbn(m.isbn),
          series: inSeries ? str(b.seriesTitle) : null,
          position: inSeries ? (num(m.numberSort) ?? num(m.number)) : null,
          openPath: `book/${encodeURIComponent(b.id)}`,
        };
      });
      return { sources, next: data.last === false ? String(page + 1) : null };
    },
  };
}

// ── Audiobookshelf ──────────────────────────────────────────────────────

interface AbsLibrary {
  id: string;
  mediaType?: string;
}
interface AbsItem {
  id: string;
  isMissing?: boolean;
  mediaType?: string;
  media?: { metadata?: { title?: string; subtitle?: string | null; authorName?: string; seriesName?: string; isbn?: string | null }; duration?: number };
}

/** "Discworld #3" → name and number; "A, B #2" (several series) → the first. */
function absSeries(s: string | undefined): { series: string | null; position: number | null } {
  const first = str(s).split(", ")[0] ?? "";
  if (!first) return { series: null, position: null };
  const m = /^(.*?)\s+#\s*([\d.]+)$/.exec(first);
  return m ? { series: m[1]!.trim(), position: num(Number(m[2])) } : { series: first, position: null };
}

function audiobookshelf(t: Talker): KindClient {
  const PAGE = 100;
  const bookLibraries = async () => {
    const { data } = await t.json<{ libraries?: AbsLibrary[] }>("api/libraries");
    if (!Array.isArray(data.libraries)) t.unlike();
    return data.libraries.filter((l) => !l.mediaType || l.mediaType === "book");
  };
  const page = (library: string, n: number) => t.json<{ results?: AbsItem[]; total?: number }>(`api/libraries/${encodeURIComponent(library)}/items?limit=${PAGE}&page=${n}`);
  return {
    async check() {
      let version: string | null = null;
      try {
        const { data } = await t.json<{ app?: string; serverVersion?: string }>("status");
        if (data.app !== "audiobookshelf") t.unlike();
        version = str(data.serverVersion) || null;
      } catch (err) {
        if (err instanceof ReadingServerError && err.status === undefined) throw err;
      }
      let count = 0;
      for (const l of await bookLibraries()) count += num((await page(l.id, 0)).data.total) ?? 0;
      return { version, count };
    },
    // The cursor is "<library index>:<page>".
    async catalog(cursor) {
      const [li, pi] = (cursor ?? "0:0").split(":").map((x) => Number(x) || 0) as [number, number];
      const libraries = await bookLibraries();
      const library = libraries[li];
      if (!library) return { sources: [], next: null };
      const { data } = await page(library.id, pi);
      if (!Array.isArray(data.results)) t.unlike();
      const sources = data.results
        .filter((i) => !i.isMissing && (!i.mediaType || i.mediaType === "book"))
        .map((i): SourceIn => {
          const m = i.media?.metadata ?? {};
          return {
            externalId: i.id,
            format: "audio",
            title: str(m.title) || "Untitled",
            authors: str(m.authorName).split(/,\s*|\s+&\s+/).map((a) => a.trim()).filter(Boolean),
            isbn: cleanIsbn(m.isbn ?? undefined),
            ...absSeries(m.seriesName),
            openPath: `item/${encodeURIComponent(i.id)}`,
          };
        });
      const more = (pi + 1) * PAGE < (num(data.total) ?? 0) && data.results.length > 0;
      return { sources, next: more ? `${li}:${pi + 1}` : li + 1 < libraries.length ? `${li + 1}:0` : null };
    },
  };
}

// ── OPDS 1.2: Calibre-Web, Calibre-Web-Automated, BookLore, any feed ───────

const ACQUISITION = "http://opds-spec.org/acquisition";
/** Navigation entries that lead to every book, best first. */
const ALL_BOOKS = [/newest|recently added|^new\b|latest|recent/i, /all books|^books$|^all\b|by title/i];

function opds(t: Talker, start: string): KindClient {
  const feedAt = async (href: string) => {
    const answer = await t.call(href, { headers: { Accept: "application/atom+xml, application/xml;q=0.9, */*;q=0.1" } });
    const root = parseXml(new TextDecoder().decode(answer.body));
    if (!root || localName(root) !== "feed") t.unlike();
    return root;
  };
  const resolve = (href: string, from: string) => new URL(href, new URL(from, t.target.url.endsWith("/") ? t.target.url : `${t.target.url}/`)).href;
  const links = (el: XmlElement) => childrenNamed(el, "link").map((l) => l.attrs);
  const isBook = (entry: XmlElement) => links(entry).some((l) => (l.rel ?? "").startsWith(ACQUISITION));
  /** The feed to read every book from: this one if it lists books; else the navigation entry that leads to all of them. */
  const bookFeed = async (href: string, depth = 0): Promise<{ feed: XmlElement; href: string }> => {
    const feed = await feedAt(href);
    const entries = childrenNamed(feed, "entry");
    if (!entries.length || entries.some(isBook) || depth >= 2) return { feed, href };
    const choices = entries.flatMap((e) => {
      const link = links(e).find((l) => (l.type ?? "").includes("atom+xml") || (l.type ?? "").includes("opds-catalog"));
      return link?.href ? [{ title: (childNamed(e, "title")?.text ?? "").trim(), href: resolve(link.href, href) }] : [];
    });
    const pick = ALL_BOOKS.map((re) => choices.find((c) => re.test(c.title))).find(Boolean) ?? choices[0];
    return pick ? bookFeed(pick.href, depth + 1) : { feed, href };
  };
  const toSource = (entry: XmlElement, from: string): SourceIn | null => {
    const acquisitions = links(entry).filter((l) => (l.rel ?? "").startsWith(ACQUISITION));
    if (!acquisitions.length) return null;
    const externalId = (childNamed(entry, "id")?.text ?? "").trim() || acquisitions[0]!.href || "";
    if (!externalId) return null;
    const content = childNamed(entry, "content")?.text ?? childNamed(entry, "summary")?.text ?? "";
    const series = /SERIES:\s*(.+?)\s*\[(\d+(?:\.\d+)?)\]/.exec(content);
    const isbn = childrenNamed(entry, "identifier").map((i) => cleanIsbn(i.text.trim())).find(Boolean) ?? null;
    let openPath: string | null = null;
    if (t.kind === "calibre-web" || t.kind === "calibre-web-automated") {
      const bookId = links(entry)
        .map((l) => /\/opds\/(?:cover|download|thumb)\/(\d+)/.exec(l.href ?? "")?.[1])
        .find(Boolean);
      if (bookId) openPath = `book/${bookId}`;
    } else {
      const page = links(entry).find((l) => l.rel === "alternate" && (l.type ?? "").startsWith("text/html"));
      if (page?.href) {
        const url = resolve(page.href, from);
        if (new URL(url).host === new URL(t.target.url).host) openPath = url;
      }
    }
    return {
      externalId,
      format: acquisitions.map((a) => formatOf(a.type ?? a.href ?? "")).find(Boolean) ?? "ebook",
      title: (childNamed(entry, "title")?.text ?? "").trim() || "Untitled",
      authors: childrenNamed(entry, "author")
        .map((a) => (childNamed(a, "name")?.text ?? "").trim())
        .filter(Boolean),
      isbn,
      series: series ? series[1]! : null,
      position: series ? Number(series[2]) : null,
      openPath,
    };
  };
  return {
    async check() {
      // A feed doesn't say how many books it has: count the first page, and say there may be more.
      const { feed } = await bookFeed(start);
      return { version: null, count: childrenNamed(feed, "entry").filter(isBook).length };
    },
    async catalog(cursor) {
      const { feed, href } = cursor ? { feed: await feedAt(cursor), href: cursor } : await bookFeed(start);
      const sources = childrenNamed(feed, "entry").flatMap((e) => toSource(e, href) ?? []);
      const next = links(feed).find((l) => l.rel === "next")?.href;
      return { sources, next: next ? resolve(next, href) : null };
    },
  };
}

// ── A person's own account: progress and "mark read" ──────────────────────

/** Where a person is in one title on the server. */
export interface ServerProgress {
  percent: number;
  page: number | null;
  /** Seconds into an audiobook. */
  seconds?: number | null;
  /** The server says they've finished it. */
  finished: boolean;
}

export interface PersonClient {
  /** Their user name there: the check that the key works. */
  whoAmI(): Promise<string>;
  /** Their progress in these titles (by `externalId`); titles they haven't opened are left out. */
  progress(titles: { externalId: string; seriesExternalId: string | null }[]): Promise<Map<string, ServerProgress>>;
  /** Marks a title read (or unread) for them there. */
  markRead(title: { externalId: string; seriesExternalId: string | null }, read: boolean): Promise<void>;
}

/** Servers whose progress Ferret reads for each person (with their own key). */
export const PROGRESS_KINDS: ReadingServerKind[] = ["kavita", "audiobookshelf"];

interface AbsProgress {
  libraryItemId?: string;
  episodeId?: string | null;
  progress?: number;
  currentTime?: number;
  duration?: number;
  isFinished?: boolean;
}

function audiobookshelfPerson(t: Talker): PersonClient {
  const me = () => t.json<{ username?: string; mediaProgress?: AbsProgress[] }>("api/me");
  return {
    async whoAmI() {
      const { data } = await me();
      return str(data.username) || t.unlike();
    },
    async progress(titles) {
      const wanted = new Set(titles.map((x) => x.externalId));
      const out = new Map<string, ServerProgress>();
      for (const p of (await me()).data.mediaProgress ?? []) {
        const id = str(p.libraryItemId);
        if (!wanted.has(id) || p.episodeId) continue;
        // `progress` goes back to 0 when a title is marked not finished, though `currentTime` stays: then time ÷ length.
        const fraction = (num(p.progress) ?? 0) || ((num(p.duration) ?? 0) > 0 ? (num(p.currentTime) ?? 0) / p.duration! : 0);
        const percent = Math.min(100, Math.max(0, fraction * 100));
        if (!p.isFinished && percent <= 0) continue;
        out.set(id, { percent: p.isFinished ? 100 : percent, page: null, seconds: num(p.currentTime) != null ? Math.round(p.currentTime!) : null, finished: !!p.isFinished });
      }
      return out;
    },
    async markRead(title, read) {
      await t.call(`api/me/progress/${encodeURIComponent(title.externalId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isFinished: read }),
      });
    },
  };
}

function kavitaPerson(t: Talker): PersonClient {
  return {
    async whoAmI() {
      const { data } = await t.json<{ username?: string }>("api/Account");
      return str(data.username) || t.unlike();
    },
    async progress(titles) {
      const out = new Map<string, ServerProgress>();
      const wanted = new Set(titles.map((x) => x.externalId));
      // One call per series: its volumes' chapters carry this person's pages read.
      for (const seriesId of new Set(titles.flatMap((x) => (x.seriesExternalId ? [x.seriesExternalId] : [])))) {
        const { data: volumes } = await t.json<(KavitaVolume & { chapters?: (KavitaChapter & { pagesRead?: number; pages?: number })[] })[]>(`api/Series/volumes?seriesId=${encodeURIComponent(seriesId)}`);
        for (const v of Array.isArray(volumes) ? volumes : []) {
          for (const c of v.chapters ?? []) {
            if (!wanted.has(String(c.id))) continue;
            const read = num(c.pagesRead) ?? 0;
            const pages = num(c.pages) ?? 0;
            if (read <= 0 || pages <= 0) continue;
            out.set(String(c.id), { percent: Math.min(100, (read / pages) * 100), page: read, finished: read >= pages });
          }
        }
      }
      return out;
    },
    async markRead(title, read) {
      if (!title.seriesExternalId) return;
      await t.call(read ? "api/Reader/mark-multiple-read" : "api/Reader/mark-multiple-unread", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seriesId: Number(title.seriesExternalId), volumeIds: [], chapterIds: [Number(title.externalId)] }),
      });
    },
  };
}

/** A person's own account on a household's server, signed in with their key; null for kinds with no progress yet. */
export function personClient(transport: ReadingServers, server: ReadingServerTarget & { kind: ReadingServerKind }, signIn: SignIn): PersonClient | null {
  const target = { url: server.url, allowLocal: server.allowLocal };
  if (server.kind === "kavita") return kavitaPerson(new Talker(transport, target, "kavita", { "x-api-key": signIn.key ?? "" }));
  if (server.kind === "audiobookshelf") return audiobookshelfPerson(new Talker(transport, target, "audiobookshelf", { Authorization: `Bearer ${signIn.key ?? ""}` }));
  return null;
}

/** The client for a household's server of this kind, signed in. */
export function kindClient(transport: ReadingServers, server: ReadingServerTarget & { kind: ReadingServerKind }, signIn: SignIn): KindClient {
  const target = { url: server.url, allowLocal: server.allowLocal };
  switch (server.kind) {
    case "calibre":
      return calibre(new Talker(transport, target, "calibre", basic(signIn)));
    case "kavita":
      return kavita(new Talker(transport, target, "kavita", { "x-api-key": signIn.key ?? "" }));
    case "komga":
      return komga(new Talker(transport, target, "komga", signIn.key ? { "X-API-Key": signIn.key } : basic(signIn)));
    case "calibre-web":
    case "calibre-web-automated":
      return opds(new Talker(transport, target, server.kind, basic(signIn)), "opds/new");
    case "booklore":
      return opds(new Talker(transport, target, "booklore", basic(signIn)), new URL(server.url).pathname.length > 1 ? "" : "api/v1/opds");
    case "opds":
      return opds(new Talker(transport, target, "opds", basic(signIn)), "");
    case "audiobookshelf":
      return audiobookshelf(new Talker(transport, target, "audiobookshelf", { Authorization: `Bearer ${signIn.key ?? ""}` }));
    default:
      throw new ReadingServerError(`${KIND_NAMES[server.kind]} isn't supported yet`);
  }
}
