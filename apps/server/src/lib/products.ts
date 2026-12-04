/**
 * Ferret's barcode books: what a barcode is.
 *
 * - Each household's own book (household_barcode) learns from items its people
 *   save with a barcode. Those are the household's words, so they stay in it.
 * - The shared book (barcode_product) holds only what the online product
 *   database (deps.products, e.g. UPCitemdb) said — public facts, asked once
 *   and kept for every household on this server. Books (an ISBN: EAN-13 978/979)
 *   are asked of Open Library instead (deps.books), when the server admin has
 *   switched book look-ups on — free, so not counted against a plan's lookups.
 *   When the product database doesn't know a code (or there's none), the Open Food Facts
 *   databases (deps.openFacts: groceries, household goods, toiletries) are asked, when
 *   the server admin has switched them on — also free.
 *   A CD's or record's barcode looks like any other, so MusicBrainz (deps.music) is
 *   asked only when someone scans as music ("Scan music"), also free.
 *
 * A name the household saved wins. What the database says is only ever
 * offered; a person applies it.
 */
import { type BookSource, MergedBooks } from "./books";
import { hardcoverConnected } from "./hardcover";
import { type BarcodeLookupStatus, type BarcodeMatch, type BookLookupStatus, type ItemProduct, type MusicLookupStatus, type OpenFactsStatus, uploadTypes } from "@ferret/shared";
import { and, count, eq, isNotNull, isNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { attachment, barcodeProduct, householdBarcode, item, serverSetting } from "../db/schema";
import { type Db, type Deps, DownloadError, type JobHandler, type ProductLookup } from "../ports";
import { addAttachment } from "./attachments";
import { allow, recordUsage } from "./plan";
import type { FileStore } from "./files";
import { type Caller, getItem, itemScope, notFound } from "./inventory";
import { savedKeyHints, saveServerKey } from "./server-keys";
import { sniffContentType } from "./sniff";
import { inList } from "./sql";
import { isPairingPayload } from "@ferret/shared/utils";

export const PRODUCT_JOB = "product.lookup";
/** Finds which of a product's images a thing's older photos are (added before their address was kept). */
export const PRODUCT_PHOTOS_JOB = "product.photos.match";
/** A code the database didn't know is asked about again after this long. */
const RETRY_UNKNOWN_MS = 30 * 86_400_000;
/** What "Add from photos" calls a thing before anyone names it — not worth remembering. */
const PLACEHOLDER = "New item";

/** UPC/EAN as digits (8–14), a 12-digit UPC-A as its 13-digit EAN form, or null if it isn't one (or is a pairing code). */
export function productCode(raw: string | null | undefined) {
  // A HomeKit/Matter pairing QR holds digits too — it's a secret, never a product: not looked up, not remembered.
  if (raw && isPairingPayload(raw)) return null;
  const digits = (raw ?? "").replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 14) return null;
  return digits.length === 12 ? `0${digits}` : digits;
}

async function entry(db: Db, barcode: string) {
  const [row] = await db.select().from(barcodeProduct).where(eq(barcodeProduct.barcode, barcode));
  return row;
}

/**
 * Worth asking (this source): never asked, or it didn't know and that was a while ago — or the "didn't know" was
 * another source's (a book's ISBN asked of the product database before book look-ups were switched on).
 */
const worthAsking = (row: typeof barcodeProduct.$inferSelect | undefined, source?: Source | null) =>
  !row ||
  (!row.external && (!row.notFoundAt || Date.now() - row.notFoundAt.getTime() > RETRY_UNKNOWN_MS || (source != null && (row.source ?? "upcitemdb") !== source.name)));

/** What a barcode is: the household's own name for it if it has one, with the online database's photos and price. */
function toMatch(
  barcode: string,
  own: typeof householdBarcode.$inferSelect | undefined,
  shared: typeof barcodeProduct.$inferSelect | undefined,
): BarcodeMatch | null {
  const name = own?.name ?? shared?.name;
  if (!name) return null;
  return {
    barcode,
    name,
    brand: own ? own.brand : (shared?.brand ?? null),
    model: own ? own.model : (shared?.model ?? null),
    source: own ? "ferret" : (shared?.source ?? "upcitemdb"),
    images: shared?.external?.images ?? [],
    typicalPriceCents: shared?.external?.typicalPriceCents,
    // Kept before currencies were noted: UPCitemdb's were always US dollars.
    ...(shared?.external?.typicalPriceCents && { priceCurrency: shared.external.currency ?? "USD" }),
    category: shared?.external?.category,
    ...(shared?.external?.description && { description: shared.external.description }),
    ...(shared?.external?.kind && { kind: shared.external.kind }),
    ...(shared?.external?.source && !own && { sourceName: shared.external.source }),
  };
}

async function ownEntry(v: Pick<Caller, "db" | "householdId">, barcode: string) {
  const [row] = await v.db
    .select()
    .from(householdBarcode)
    .where(and(eq(householdBarcode.householdId, v.householdId), eq(householdBarcode.barcode, barcode)));
  return row;
}

// ── The online database's allowance (Settings → Server) ─────────────────────────────────────────────────────────

const QUOTA_KEY = "products.quota";

/** Keeps what the database last said about its allowance (a used-up one included: the lookup then throws). */
async function keepQuota(deps: Pick<Deps, "db" | "products">) {
  const q = deps.products?.quota?.();
  if (!q) return;
  const value = JSON.stringify({ limit: q.limit, remaining: q.remaining, resetsAt: q.resetsAt.toISOString(), checkedAt: new Date().toISOString() });
  await deps.db.insert(serverSetting).values({ key: QUOTA_KEY, value }).onConflictDoUpdate({ target: serverSetting.key, set: { value } });
}

/**
 * Whether online lookups are on, and what's left of the database's allowance as of the last lookup — counted as full
 * again once its reset time has passed. Null quota: nothing asked yet (or the database doesn't say).
 */
export async function barcodeLookupStatus(deps: Pick<Deps, "db" | "products">, now = new Date()): Promise<BarcodeLookupStatus> {
  if (!deps.products) return { on: false, quota: null };
  const [row] = await deps.db.select().from(serverSetting).where(eq(serverSetting.key, QUOTA_KEY));
  if (!row) return { on: true, quota: null };
  const q = JSON.parse(row.value) as NonNullable<BarcodeLookupStatus["quota"]>;
  return { on: true, quota: new Date(q.resetsAt) <= now ? { ...q, remaining: q.limit } : q };
}

// ── Books (Open Library, by ISBN) ─────────────────────────────────────────────────────────────────────────────

const BOOKS_KEY = "books.enabled";

/** An ISBN as a barcode: EAN-13 starting 978 or 979 ("Bookland"). */
export const isIsbn = (barcode: string) => /^97[89]\d{10}$/.test(barcode);

export async function booksEnabled(db: Db) {
  const [row] = await db.select().from(serverSetting).where(eq(serverSetting.key, BOOKS_KEY));
  return row?.value === "true";
}

export async function setBooksEnabled(db: Db, enabled: boolean) {
  await db.insert(serverSetting).values({ key: BOOKS_KEY, value: String(enabled) }).onConflictDoUpdate({ target: serverSetting.key, set: { value: String(enabled) } });
}

/** Where the server admin's Google Books key is kept (sealed: lib/server-keys.ts). */
export const GOOGLE_BOOKS_KEY = "books.google.key";

/** For Settings → Server. */
export async function bookLookupStatus(deps: Pick<Deps, "db" | "books" | "googleBooks">): Promise<BookLookupStatus> {
  const [kept] = await deps.db.select({ n: count() }).from(barcodeProduct).where(and(inList(barcodeProduct.source, ["openlibrary", "googlebooks"]), isNotNull(barcodeProduct.external)));
  return {
    available: Boolean(deps.books),
    enabled: await booksEnabled(deps.db),
    books: kept?.n ?? 0,
    google: { available: Boolean(deps.googleBooks), hint: (await savedKeyHints(deps.db, GOOGLE_BOOKS_KEY)).get(GOOGLE_BOOKS_KEY) ?? null },
  };
}

/** Save the Google Books key (checked with Google first), or remove it with null. */
export async function setGoogleBooksKey(deps: Pick<Deps, "db" | "books" | "googleBooks">, filesKey: string, key: string | null) {
  if (!deps.googleBooks) throw new HTTPException(409, { message: "Google Books isn't available on this server" });
  if (key != null) {
    const ok = await deps.googleBooks.check(key).catch(() => {
      throw new HTTPException(502, { message: "Couldn't reach Google Books to check the key — try again in a while" });
    });
    if (!ok) throw new HTTPException(422, { message: "Google didn't accept that key — check the Books API is enabled for its project" });
  }
  await saveServerKey(deps.db, filesKey, GOOGLE_BOOKS_KEY, key);
  // Books Open Library didn't know are asked again — of Google too, now.
  if (key != null) await deps.db.delete(barcodeProduct).where(and(eq(barcodeProduct.source, "openlibrary"), isNull(barcodeProduct.external)));
  return bookLookupStatus(deps);
}

// ── The Open Food Facts databases (groceries, household goods, toiletries) ─────────────────────────────────────

const OPEN_FACTS_KEY = "openfacts.enabled";

export async function openFactsEnabled(db: Db) {
  const [row] = await db.select().from(serverSetting).where(eq(serverSetting.key, OPEN_FACTS_KEY));
  return row?.value === "true";
}

export async function setOpenFactsEnabled(db: Db, enabled: boolean) {
  await db.insert(serverSetting).values({ key: OPEN_FACTS_KEY, value: String(enabled) }).onConflictDoUpdate({ target: serverSetting.key, set: { value: String(enabled) } });
}

export async function openFactsStatus(deps: Pick<Deps, "db" | "openFacts">): Promise<OpenFactsStatus> {
  const [kept] = await deps.db.select({ n: count() }).from(barcodeProduct).where(and(eq(barcodeProduct.source, "openfacts"), isNotNull(barcodeProduct.external)));
  return { available: Boolean(deps.openFacts), enabled: await openFactsEnabled(deps.db), products: kept?.n ?? 0 };
}

// ── Music (MusicBrainz, when scanning as music) ──────────────────────────────────────────────────────────────

const MUSIC_KEY = "music.enabled";

export async function musicEnabled(db: Db) {
  const [row] = await db.select().from(serverSetting).where(eq(serverSetting.key, MUSIC_KEY));
  return row?.value === "true";
}

export async function setMusicEnabled(db: Db, enabled: boolean) {
  await db.insert(serverSetting).values({ key: MUSIC_KEY, value: String(enabled) }).onConflictDoUpdate({ target: serverSetting.key, set: { value: String(enabled) } });
}

/** "Scan music" can be offered: the server has MusicBrainz and its admin switched it on. */
export async function musicLookupsOn(deps: Pick<Deps, "db" | "music">) {
  return Boolean(deps.music) && (await musicEnabled(deps.db));
}

export async function musicLookupStatus(deps: Pick<Deps, "db" | "music">): Promise<MusicLookupStatus> {
  const [kept] = await deps.db.select({ n: count() }).from(barcodeProduct).where(and(eq(barcodeProduct.source, "musicbrainz"), isNotNull(barcodeProduct.external)));
  return { available: Boolean(deps.music), enabled: await musicEnabled(deps.db), releases: kept?.n ?? 0 };
}

/** What a code is scanned as: anything (the usual), or music ("Scan music" — asked of MusicBrainz first). */
export type ScanAs = "any" | "music";

type Source = { lookup: ProductLookup; name: "upcitemdb" | "openlibrary" | "googlebooks" | "musicbrainz" | "openfacts"; counted: boolean };

/**
 * Who to ask about a code, in turn. An ISBN (books switched on): every book source at once — Open Library, Google
 * Books with its key, Hardcover once connected — merged field by field (lib/books.ts). Else the online product database (UPCitemdb), then the
 * Open Food Facts databases (switched on). Empty: nobody.
 */
async function sourcesFor(deps: Pick<Deps, "db" | "products" | "books" | "openFacts" | "googleBooks" | "hardcover">, barcode: string): Promise<Source[]> {
  if (isIsbn(barcode) && deps.books && (await booksEnabled(deps.db))) {
    const books: BookSource[] = [{ name: "Open Library", lookup: deps.books }];
    if (deps.googleBooks && (await savedKeyHints(deps.db, GOOGLE_BOOKS_KEY)).size) books.push({ name: "Google Books", lookup: deps.googleBooks });
    if (deps.hardcover && (await hardcoverConnected(deps.db))) books.push({ name: "Hardcover", lookup: deps.hardcover });
    return [{ lookup: books.length > 1 ? new MergedBooks(books) : deps.books, name: "openlibrary", counted: false }];
  }
  const sources: Source[] = [];
  if (deps.products) sources.push({ lookup: deps.products, name: "upcitemdb", counted: true });
  if (deps.openFacts && (await openFactsEnabled(deps.db))) sources.push({ lookup: deps.openFacts, name: "openfacts", counted: false });
  return sources;
}

/** Ask one source about a code; remember what it said. False when it didn't know (remembered as unknown under `unknownAs`, if given). */
async function askDatabase(deps: Pick<Deps, "db" | "products">, barcode: string, source: Source, unknownAs: Source["name"] | null = source.name) {
  let product;
  try {
    product = await source.lookup.lookup(barcode);
  } finally {
    if (source.name === "upcitemdb") await keepQuota(deps).catch(() => {});
  }
  if (!product) {
    if (unknownAs) await rememberUnknown(deps.db, barcode, unknownAs);
    return false;
  }
  const fields = { name: product.title, brand: product.brand ?? null, model: product.model ?? null, source: source.name, external: product };
  await deps.db
    .insert(barcodeProduct)
    .values({ barcode, ...fields })
    .onConflictDoUpdate({ target: barcodeProduct.barcode, set: { ...fields, notFoundAt: null } });
  return true;
}

async function rememberUnknown(db: Db, barcode: string, source: Source["name"]) {
  // Another source's answer stays: MusicBrainz not knowing a code UPCitemdb named doesn't unname it.
  if ((await entry(db, barcode))?.external) return;
  await db
    .insert(barcodeProduct)
    .values({ barcode, notFoundAt: new Date(), source })
    .onConflictDoUpdate({ target: barcodeProduct.barcode, set: { notFoundAt: new Date(), source } });
}

/**
 * Ask each source in turn until one knows the code. When none does, it's remembered as unknown under the first one's
 * name (so the line is asked again in a month) — unless one failed, which throws (a job tries again later).
 */
async function askInTurn(deps: Pick<Deps, "db" | "products">, barcode: string, sources: Source[], counted?: () => Promise<unknown>) {
  let failed: unknown = null;
  for (const source of sources) {
    try {
      if (source.counted && counted) await counted();
      if (await askDatabase(deps, barcode, source, null)) return true;
    } catch (err) {
      failed = err;
    }
  }
  if (failed) throw failed;
  if (sources[0]) await rememberUnknown(deps.db, barcode, sources[0].name);
  return false;
}

/**
 * What a scanned barcode is, for this household: its own book, else the shared
 * one, else (if configured) asked of the online database now — the person is
 * waiting at the scanner, and it's one request with a timeout. Null when nobody knows.
 */
export async function lookupBarcode(v: Pick<Caller, "db" | "deps" | "householdId" | "userId">, raw: string, as: ScanAs = "any"): Promise<BarcodeMatch | null> {
  const barcode = productCode(raw);
  if (!barcode) return null;
  const deps = { db: v.db, products: v.deps.products };
  const own = await ownEntry(v, barcode);
  let row = await entry(deps.db, barcode);
  // Scanned as music: MusicBrainz first — its answer (artist, format, year, cover) beats a shop database's, so it
  // replaces one; if it doesn't know the code, the usual source below still gets asked.
  if (as === "music" && !own && v.deps.music && (await musicEnabled(v.db))) {
    const music: Source = { lookup: v.deps.music, name: "musicbrainz", counted: false };
    if (!row || row.source !== "musicbrainz" || worthAsking(row, music)) {
      try {
        await askDatabase(deps, barcode, music);
      } catch (err) {
        console.warn(`Music lookup failed for ${barcode}: ${String(err)}`);
      }
      row = await entry(deps.db, barcode);
    }
  }
  const sources = await sourcesFor({ ...deps, books: v.deps.books, openFacts: v.deps.openFacts, googleBooks: v.deps.googleBooks, hardcover: v.deps.hardcover }, barcode);
  if (!own && !row?.name && sources[0] && worthAsking(row, sources[0])) {
    // A plan may limit the online product database's lookups (lib/plan.ts); the free sources are asked anyway, and
    // Ferret's own barcode book always answers.
    const usable = sources[0].counted && !(await allow(v, "barcode.lookup")).ok ? sources.filter((s) => !s.counted) : sources;
    try {
      await askInTurn(deps, barcode, usable, () => recordUsage(v, "barcode.lookup"));
    } catch (err) {
      console.warn(`Barcode lookup failed for ${barcode}: ${String(err)}`);
    }
    row = await entry(deps.db, barcode);
  }
  return toMatch(barcode, own, row);
}

/** Learn from an item someone saved: in this household, its barcode is that thing. */
export async function rememberBarcode(
  v: Pick<Caller, "db" | "householdId">,
  it: { barcode: string | null; name: string; brand: string | null; model: string | null },
) {
  const barcode = productCode(it.barcode);
  if (!barcode || !it.name.trim() || it.name === PLACEHOLDER) return;
  const fields = { name: it.name, brand: it.brand, model: it.model };
  await v.db
    .insert(householdBarcode)
    .values({ householdId: v.householdId, barcode, ...fields })
    .onConflictDoUpdate({ target: [householdBarcode.householdId, householdBarcode.barcode], set: fields });
}

/** Background job: ask the online database about a code (for an item page's photos and price). Retried on errors. */
export function productLookupJob(deps: Pick<Deps, "db" | "products" | "books" | "openFacts" | "googleBooks" | "hardcover">): JobHandler {
  return async (payload) => {
    const { barcode: raw, free } = payload as { barcode?: string; free?: boolean };
    const barcode = productCode(raw);
    if (!barcode) return;
    const sources = await sourcesFor(deps, barcode);
    // `free`: the plan's online lookups were used up when it was queued — only the free sources.
    if (sources[0] && worthAsking(await entry(deps.db, barcode), sources[0])) await askInTurn(deps, barcode, free ? sources.filter((s) => !s.counted) : sources);
  };
}

/** After an item gets a barcode: ask the online database in the background, unless it's been asked. */
export async function queueProductLookup(v: Pick<Caller, "db" | "deps" | "householdId" | "userId">, raw: string | null | undefined) {
  const barcode = productCode(raw);
  if (!barcode || !v.deps.jobs) return;
  const sources = await sourcesFor({ db: v.db, products: v.deps.products, books: v.deps.books, openFacts: v.deps.openFacts, googleBooks: v.deps.googleBooks, hardcover: v.deps.hardcover }, barcode);
  if (!sources[0] || !worthAsking(await entry(v.db, barcode), sources[0])) return;
  let free = false;
  if (sources[0].counted) {
    if ((await allow(v, "barcode.lookup")).ok) await recordUsage(v, "barcode.lookup");
    else if (sources.some((s) => !s.counted)) free = true;
    else return;
  }
  await v.deps.jobs.enqueue(PRODUCT_JOB, free ? { barcode, free } : { barcode });
}

/** The online database's details for an item's barcode, offered on its page. */
export async function itemProduct(v: Caller, itemId: string): Promise<ItemProduct> {
  const it = await getItem(v, itemId);
  const barcode = productCode(it.barcode);
  if (!barcode) return v.deps.products || v.deps.openFacts ? { status: "none" } : { status: "off" };
  const sources = await sourcesFor({ db: v.db, products: v.deps.products, books: v.deps.books, openFacts: v.deps.openFacts, googleBooks: v.deps.googleBooks, hardcover: v.deps.hardcover }, barcode);
  if (!sources[0]) return { status: "off" };
  const row = await entry(v.db, barcode);
  if (row?.external) {
    const images = row.external.images;
    const added = images.length
      ? (
          await v.db
            .select({ url: attachment.sourceUrl })
            .from(attachment)
            .where(and(eq(attachment.householdId, v.householdId), eq(attachment.itemId, it.id), eq(attachment.kind, "photo"), isNotNull(attachment.sourceUrl), isNull(attachment.deletedAt)))
        )
          .map((a) => a.url!)
          .filter((url) => images.includes(url))
      : [];
    // Photos added from this card before their address was kept: matched once in the background (lib below).
    if (images.length && v.deps.jobs && v.deps.downloader) {
      const older = await unmatchedProductPhotos(v.db, v.householdId, it.id, row.external.title);
      if (older.length) await v.deps.jobs.enqueue(PRODUCT_PHOTOS_JOB, { householdId: v.householdId, itemId: it.id });
    }
    return { status: it.productDismissedFor === barcode ? "dismissed" : "found", product: row.external, ...(added.length ? { added } : {}) };
  }
  if (worthAsking(row, sources[0])) {
    await queueProductLookup(v, barcode); // e.g. a barcode saved before lookups were turned on
    return { status: "pending" };
  }
  return { status: "none" };
}

/** Hide an item's product suggestions (until its barcode changes), or show them again (`hide` false). */
export async function dismissProduct(v: Caller, itemId: string, hide = true) {
  const it = await getItem(v, itemId);
  await v.db.update(item).set({ productDismissedFor: hide ? productCode(it.barcode) : null }).where(and(eq(item.id, it.id), itemScope(v, { gone: "include" })));
}

/**
 * "Use this photo": download one of the product's images and attach it. The URL
 * comes from the stored lookup (the client only picks an index), must be https,
 * and goes through deps.downloader like "add from a web address" — public
 * internet only, photo types only, capped in size and time — since a third-party
 * database chose it. Inline rather than a job: one bounded request the person is waiting for.
 */
export async function useProductPhoto(v: Caller, files: FileStore, itemId: string, index: number) {
  const it = await getItem(v, itemId);
  const barcode = productCode(it.barcode);
  const product = barcode ? (await entry(v.db, barcode))?.external : undefined;
  const url = product?.images[index];
  if (!url) throw notFound("Product photo");
  if (!url.startsWith("https://")) throw new HTTPException(422, { message: "That photo isn't on a secure address" });
  if (!v.deps.downloader) throw new HTTPException(409, { message: "Downloading from the web isn't available on this server" });
  const got = await v.deps.downloader
    .get(url, {
      maxBytes: 8 * 1024 * 1024,
      contentTypes: uploadTypes.photo,
      accepts: (head) => uploadTypes.photo.includes(sniffContentType(head) ?? ""),
    })
    .catch((err: unknown) => {
      if (err instanceof DownloadError) throw new HTTPException(502, { message: `Couldn't fetch that photo — try another (${err.message})` });
      throw err;
    });
  // Tapped twice (or added another way before): one copy is enough. Same size first, then the bytes themselves.
  const sameSize = await v.db
    .select({ id: attachment.id, blobKey: attachment.blobKey })
    .from(attachment)
    .where(and(eq(attachment.householdId, v.householdId), eq(attachment.itemId, it.id), eq(attachment.kind, "photo"), eq(attachment.size, got.bytes.length), isNull(attachment.deletedAt)));
  for (const f of sameSize) {
    const bytes = await files.get(v.householdId, f.blobKey).catch(() => null);
    if (bytes && sameBytes(bytes, got.bytes)) {
      // Remembered from now on (a photo added before addresses were kept), so the card shows it as added.
      await v.db.update(attachment).set({ sourceUrl: url }).where(eq(attachment.id, f.id));
      throw new HTTPException(409, { message: "That one is already one of its photos" });
    }
  }
  const added = await addAttachment(v, files, it.id, { bytes: got.bytes, filename: `${(product?.title ?? "product").slice(0, 60)}.jpg`, kind: "photo" });
  await v.db.update(attachment).set({ sourceUrl: url }).where(eq(attachment.id, added.id));
  return added;
}

/** A thing's photos that came from the barcode card (named after the product) with no address kept yet. */
async function unmatchedProductPhotos(db: Db, householdId: string, itemId: string, title: string | undefined) {
  return db
    .select({ id: attachment.id, blobKey: attachment.blobKey, size: attachment.size })
    .from(attachment)
    .where(
      and(
        eq(attachment.householdId, householdId),
        eq(attachment.itemId, itemId),
        eq(attachment.kind, "photo"),
        eq(attachment.filename, `${(title ?? "product").slice(0, 60)}.jpg`),
        isNull(attachment.sourceUrl),
        isNull(attachment.deletedAt),
      ),
    );
}

/**
 * Background job: which of the product's images are a thing's older photos from the barcode card — each image is
 * downloaded once (the guarded downloader) and compared byte for byte. A match keeps its address, anything else is
 * marked checked (""), so it's asked once per photo.
 */
export function productPhotosJob(deps: Pick<Deps, "db" | "downloader">, files: FileStore): JobHandler {
  return async (payload) => {
    const { householdId, itemId } = payload as { householdId: string; itemId: string };
    if (!deps.downloader) return;
    const [it] = await deps.db.select({ barcode: item.barcode }).from(item).where(and(eq(item.id, itemId), eq(item.householdId, householdId)));
    const barcode = productCode(it?.barcode);
    const product = barcode ? (await entry(deps.db, barcode))?.external : undefined;
    if (!product?.images.length) return;
    const older = await unmatchedProductPhotos(deps.db, householdId, itemId, product.title);
    if (!older.length) return;
    const left = new Map(older.map((o) => [o.id, o]));
    for (const url of product.images.slice(0, 8)) {
      if (!left.size) break;
      if (!url.startsWith("https://")) continue;
      const got = await deps.downloader
        .get(url, { maxBytes: 8 * 1024 * 1024, contentTypes: uploadTypes.photo, accepts: (head) => uploadTypes.photo.includes(sniffContentType(head) ?? "") })
        .catch(() => null);
      if (!got) continue;
      for (const o of left.values()) {
        if (o.size !== got.bytes.length) continue;
        const bytes = await files.get(householdId, o.blobKey).catch(() => null);
        if (bytes && sameBytes(bytes, got.bytes)) {
          await deps.db.update(attachment).set({ sourceUrl: url }).where(eq(attachment.id, o.id));
          left.delete(o.id);
        }
      }
    }
    for (const id of left.keys()) await deps.db.update(attachment).set({ sourceUrl: "" }).where(eq(attachment.id, id));
  };
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
