/**
 * Matching a reading server's titles to the household's book things (lib/reading-servers.ts): where the Library
 * succeeds or fails. A source never makes a thing; no match leaves it unlinked.
 * - **ISBN**: a source's ISBN is a book thing's barcode → linked.
 * - **Series and number**: a comic or volume with a series and number, and a thing numbered so in a collection of that
 *   name → linked (comics often have no ISBN).
 * - **Title + author** (normalised: case, punctuation, a leading "The"/"A"/"An", a subtitle after ":" or ";"): exactly
 *   one book thing with that title sharing the first author's surname → linked; more than one, or the title without
 *   an author to compare, → "maybe" (a person links it with a tap).
 * A link a person refused ("Not this book") is never made again.
 */

/** "The Fellowship of the Ring: Being the First Part…" → "fellowship of the ring". */
export function titleWords(title: string) {
  const main = title.split(/[:;]|\s[-–—]\s|\s\(/)[0] ?? title;
  return main
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(the|a|an)\s+/, "");
}

/** "Mary Wollstonecraft Shelley", "Shelley, Mary" → "shelley". */
export function surname(author: string | undefined | null) {
  if (!author) return "";
  const a = author.includes(",") ? author.split(",")[0]! : author.trim().split(/\s+/).at(-1)!;
  return a
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/** "frankenstein|shelley": the key a source and a thing are compared on. */
export const titleKey = (title: string, authors: string[]) => `${titleWords(title)}|${surname(authors[0])}`;

/** A book thing as matching sees it. */
export interface BookThing {
  id: string;
  name: string;
  /** Its authors, as the book look-ups save them ("Mary Shelley, Percy Shelley"). */
  brand: string | null;
  barcode: string | null;
  collection: string | null;
  collectionNumber: number | null;
}

export interface SourceToMatch {
  isbn: string | null;
  series: string | null;
  position: number | null;
  title: string;
  authors: string[];
  refused: string[];
}

const digits = (s: string | null) => (s ?? "").replace(/[\s-]/g, "");

/** Indexes of a household's book things, built once per sync. */
export function bookIndex(things: BookThing[]) {
  const byIsbn = new Map<string, BookThing[]>();
  const bySeries = new Map<string, BookThing[]>();
  const byTitle = new Map<string, BookThing[]>();
  const push = <K>(m: Map<K, BookThing[]>, k: K, t: BookThing) => m.set(k, [...(m.get(k) ?? []), t]);
  for (const t of things) {
    if (t.barcode) push(byIsbn, digits(t.barcode), t);
    if (t.collection && t.collectionNumber !== null) push(bySeries, `${titleWords(t.collection)}#${t.collectionNumber}`, t);
    push(byTitle, titleWords(t.name), t);
  }
  return { byIsbn, bySeries, byTitle };
}

export type Match = { itemId: string; by: "isbn" | "series" | "title" } | { maybe: string[] } | null;

/** Which thing a source is (linked), which it might be (a tap), or none. */
export function matchSource(source: SourceToMatch, index: ReturnType<typeof bookIndex>): Match {
  const allowed = (t: BookThing) => !source.refused.includes(t.id);
  const one = (list: BookThing[] | undefined) => {
    const ok = (list ?? []).filter(allowed);
    return ok.length === 1 ? ok[0]! : null;
  };
  if (source.isbn) {
    const t = one(index.byIsbn.get(digits(source.isbn)));
    if (t) return { itemId: t.id, by: "isbn" };
  }
  if (source.series && source.position !== null) {
    const t = one(index.bySeries.get(`${titleWords(source.series)}#${source.position}`));
    if (t) return { itemId: t.id, by: "series" };
  }
  const sameTitle = (index.byTitle.get(titleWords(source.title)) ?? []).filter(allowed);
  if (!sameTitle.length) return null;
  const name = surname(source.authors[0]);
  // A thing with an ISBN that isn't this source's is another edition: still the same book, so it can match by title.
  const sameAuthor = name ? sameTitle.filter((t) => (t.brand ?? "").split(",").some((a) => surname(a) === name)) : [];
  if (sameAuthor.length === 1) return { itemId: sameAuthor[0]!.id, by: "title" };
  return { maybe: (sameAuthor.length ? sameAuthor : sameTitle).map((t) => t.id) };
}
