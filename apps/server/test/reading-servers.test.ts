/**
 * Reading servers (lib/reading-servers.ts, lib/reading-kinds.ts): answers recorded from real Calibre, Kavita, Komga,
 * Calibre-Web and Calibre servers (test/fixtures/reading-servers, scrubbed of addresses and keys) are replayed, so an
 * upstream change to what a server answers shows up here rather than in someone's Library.
 */
import { describe, expect, it } from "vitest";
import { cleanIsbn, formatOf, kindClient, type SourceIn } from "../src/lib/reading-kinds";
import { matchSource, bookIndex, titleWords, surname } from "../src/lib/reading-match";
import { ReadingServerError } from "../src/ports";
import { parseXml, childrenNamed } from "../src/lib/xml";
import { type Recorded, recorded, ReplayReadingServers as Replay, setup } from "./helpers";

type TestUser = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["user"]>>;

/** The good answer, or — the sign-in wrong — the refusal recorded (a server refuses a wrong sign-in everywhere). */
const bySignIn = (good: (h: Record<string, string>) => boolean) => (m: Recorded[], h: Record<string, string>) =>
  good(h) ? (m.find((r) => r.status < 400) ?? m[0]) : (m.find((r) => r.status >= 400) ?? (m[0] ? { ...m[0], status: 401, body: "" } : undefined));
const basicFor = (user: string, password: string) => `Basic ${btoa(`${user}:${password}`)}`;

async function everything(client: ReturnType<typeof kindClient>) {
  const all: SourceIn[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 20; i++) {
    const page: { sources: SourceIn[]; next: string | null } = await client.catalog(cursor);
    all.push(...page.sources);
    if (!page.next) break;
    cursor = page.next;
  }
  return all;
}

const target = (kind: Parameters<typeof kindClient>[1]["kind"], url = "http://books.example") => ({ kind, url, allowLocal: false });

describe("what each kind of server answers", () => {
  it("Calibre's content server: ISBNs, series and its book page", async () => {
    const client = kindClient(new Replay(recorded("calibre-9.19.0")), target("calibre"), {});
    expect(await client.check()).toEqual({ version: "9.19.0", count: 10 });
    const books = await everything(client);
    expect(books).toHaveLength(10);
    expect(books.find((b) => b.isbn === "9780141439471")).toMatchObject({
      title: "Frankenstein; or, The modern Prometheus",
      authors: ["Mary Wollstonecraft Shelley"],
      format: "ebook",
      openPath: expect.stringMatching(/^#book_id=\d+&library_id=library&panel=book_details$/),
    });
    expect(books.filter((b) => b.series === "Sherlock Holmes").map((b) => b.position)).toContain(3);
  });

  it("Kavita: its API with the user's key — chapters' ISBNs, numbered comics as their series' issues", async () => {
    const rows = recorded("kavita-0.9.1.4");
    const replay = new Replay(rows, bySignIn((h) => h["x-api-key"] === "good"));
    const client = kindClient(replay, target("kavita"), { key: "good" });
    expect(await client.check()).toEqual({ version: "0.9.1.4", count: 12 });
    const books = await everything(client);
    expect(books.find((b) => b.isbn === "9780141439846")).toMatchObject({ format: "ebook", openPath: expect.stringMatching(/^library\/1\/series\/\d+$/) });
    // Kavita names a series by its folder: "Ferret Test Comics (1)" (matching drops the "(1)").
    const comics = books.filter((b) => b.series === "Ferret Test Comics (1)");
    expect(comics.map((c) => c.position).sort()).toEqual([1, 2, 3]);
    expect(comics.every((c) => c.format === "comic")).toBe(true);
    expect(replay.calls.every((c) => c.headers["x-api-key"] === "good")).toBe(true);
    // A key Kavita refuses: said so, in words a person can act on.
    await expect(kindClient(new Replay(rows, bySignIn((h) => h["x-api-key"] === "good")), target("kavita"), { key: "wrong" }).check()).rejects.toThrow(/Kavita refused the sign-in — check the key/);
  });

  it("Komga: its books with ISBN, series and number; a wrong password is refused", async () => {
    const rows = recorded("komga-1.30.2");
    const good = basicFor("reader@example.com", "secret");
    const pick = bySignIn((h) => h.Authorization === good);
    const client = kindClient(new Replay(rows, pick), target("komga"), { username: "reader@example.com", password: "secret" });
    expect(await client.check()).toMatchObject({ version: "1.30.2" });
    const books = await everything(client);
    expect(books.find((b) => b.title === "The Warranty Expires")).toMatchObject({ series: "Ferret Test Comics", position: 3, format: "comic", authors: ["Ferret Dev"] });
    await expect(kindClient(new Replay(rows, pick), target("komga"), { username: "reader@example.com", password: "wrong" }).check()).rejects.toThrow(/Komga refused the sign-in/);
  });

  it("Calibre-Web: OPDS, the series from the entry's content, and its book page", async () => {
    const client = kindClient(new Replay(recorded("calibre-web")), target("calibre-web"), { username: "reader", password: "secret" });
    const books = await everything(client);
    expect(books).toHaveLength(10);
    expect(books.find((b) => b.title === "The Adventures of Sherlock Holmes")).toMatchObject({
      series: "Sherlock Holmes",
      position: 3,
      authors: ["Arthur Conan Doyle"],
      isbn: null, // no OPDS feed carries one: matched by title + author
      format: "ebook",
      openPath: "book/3",
    });
  });

  it("any OPDS feed: from its navigation to the feed with every book", async () => {
    const replay = new Replay(recorded("opds-calibre-9"));
    const books = await everything(kindClient(replay, target("opds", "http://books.example/opds"), {}));
    expect(books.length).toBe(10);
    expect(replay.calls.map((c) => c.path)).toContain("opds/navcatalog/4f6e6577657374?library_id=library"); // "By Newest"
    expect(books.every((b) => b.openPath === null)).toBe(true);
  });

  it("an address that answers like something else is said so", async () => {
    const html = new Replay([{ method: "GET", path: "api/Server/server-info-slim", status: 200, headers: {}, body: "<!doctype html><html></html>" }]);
    await expect(kindClient(html, target("kavita"), { key: "k" }).check()).rejects.toThrow(/didn't answer like Kavita/);
    const redirect = { request: async () => ({ status: 302, headers: { location: "https://books.example/login?next=x" }, body: new Uint8Array() }) };
    await expect(kindClient(redirect, target("calibre"), {}).check()).rejects.toThrow("Calibre's address redirects to https://books.example/login — use that address instead");
  });
});

describe("reading the pieces", () => {
  it("ISBNs: ISBN-13s kept, ISBN-10s made 13, anything else dropped", () => {
    expect(cleanIsbn("urn:isbn:978-0-14-143947-1")).toBe("9780141439471");
    expect(cleanIsbn("0141439475")).toBe("9780141439471");
    expect(cleanIsbn("9790123456785")).toBeNull(); // printed music
    expect(cleanIsbn("B00ABCDEFG")).toBeNull();
  });

  it("formats from extensions and types", () => {
    expect(formatOf("application/epub+zip")).toBe("ebook");
    expect(formatOf(".cbz")).toBe("comic");
    expect(formatOf("application/pdf")).toBe("pdf");
    expect(formatOf("audio/mpeg")).toBe("audio");
    expect(formatOf("text/plain")).toBeNull();
  });

  it("the XML reader: entities, CDATA, prefixes, nothing from a DOCTYPE", () => {
    const root = parseXml(`<?xml version="1.0"?><!DOCTYPE feed [<!ENTITY x SYSTEM "file:///etc/passwd">]><feed><entry><title>Tom &amp; Jerry &#x2019;s</title><dc:identifier>urn:isbn:9780141439471</dc:identifier><content><![CDATA[SERIES: A <b>[2]</b>]]></content><x>&x;</x></entry></feed>`)!;
    const [entry] = childrenNamed(root, "entry");
    expect(childrenNamed(entry!, "title")[0]!.text).toBe("Tom & Jerry ’s");
    expect(childrenNamed(entry!, "identifier")[0]!.text).toBe("urn:isbn:9780141439471");
    expect(childrenNamed(entry!, "content")[0]!.text).toBe("SERIES: A <b>[2]</b>");
    expect(childrenNamed(entry!, "x")[0]!.text).toBe("&x;");
  });
});

describe("matching titles to books", () => {
  const things = [
    { id: "frank", name: "Frankenstein", brand: "Mary Shelley", barcode: "9780141439471", collection: null, collectionNumber: null },
    { id: "holmes3", name: "The Adventures of Sherlock Holmes", brand: "Arthur Conan Doyle", barcode: null, collection: "Sherlock Holmes", collectionNumber: 3 },
    { id: "emma1", name: "Emma", brand: "Jane Austen", barcode: null, collection: null, collectionNumber: null },
    { id: "emma2", name: "Emma", brand: "Jane Austen", barcode: "9780141439587", collection: null, collectionNumber: null },
    { id: "comic2", name: "Ferret Test Comics #2", brand: null, barcode: null, collection: "Ferret Test Comics", collectionNumber: 2 },
  ];
  const index = bookIndex(things);
  const source = (s: Partial<Parameters<typeof matchSource>[0]>) => ({ isbn: null, series: null, position: null, title: "", authors: [], refused: [], ...s });

  it("by ISBN, by series and number, by title and author's surname; two of the same is a maybe", () => {
    expect(matchSource(source({ isbn: "9780141439471", title: "Something else" }), index)).toEqual({ itemId: "frank", by: "isbn" });
    expect(matchSource(source({ series: "Ferret Test Comics", position: 2, title: "Issue Two" }), index)).toEqual({ itemId: "comic2", by: "series" });
    expect(matchSource(source({ title: "Frankenstein; or, The modern Prometheus", authors: ["Mary Wollstonecraft Shelley"] }), index)).toEqual({ itemId: "frank", by: "title" });
    expect(matchSource(source({ title: "Adventures of Sherlock Holmes", authors: ["Doyle, Arthur Conan"] }), index)).toEqual({ itemId: "holmes3", by: "title" });
    expect(matchSource(source({ title: "Emma", authors: ["Jane Austen"] }), index)).toEqual({ maybe: ["emma1", "emma2"] });
    // The title without an author to compare: a maybe, never a link.
    expect(matchSource(source({ title: "Frankenstein" }), index)).toEqual({ maybe: ["frank"] });
    expect(matchSource(source({ title: "Dracula", authors: ["Bram Stoker"] }), index)).toBeNull();
  });

  it("never links to a thing a person said it isn't", () => {
    expect(matchSource(source({ isbn: "9780141439471", title: "Frankenstein", authors: ["Mary Shelley"], refused: ["frank"] }), index)).toBeNull();
  });

  it("normalises titles and surnames", () => {
    expect(titleWords("The Fellowship of the Ring: Being the First Part")).toBe("fellowship of the ring");
    expect(titleWords("Café & Crêpes")).toBe("cafe and crepes");
    expect(surname("Shelley, Mary")).toBe("shelley");
    expect(surname("H. G. Wells")).toBe("wells");
  });
});

describe("connecting a server and syncing its catalog", () => {
  async function library() {
    const rows = recorded("calibre-9.19.0");
    const replay = new Replay(rows);
    const env = await setup({ readingServers: replay });
    const ann = await env.user("ann");
    return { ...env, replay, ann };
  }
  const send = (u: TestUser, method: string, path: string, body?: unknown) => u.as(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });

  it("connects, syncs, links books by ISBN and title, and shows them on the thing's page", async () => {
    const { ann, jobs } = await library();
    const frank = await ann.addItem({ name: "Frankenstein", brand: "Mary Shelley", barcode: "9780141439471" });
    const holmes = await ann.addItem({ name: "The Adventures of Sherlock Holmes", brand: "Arthur Conan Doyle", barcode: "9780140439076" });
    const res = await send(ann, "POST", "/api/v1/reading-servers", { kind: "calibre", url: "http://books.example/" });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ kind: "calibre", name: "Calibre", url: "http://books.example", signIn: { kind: "none" }, version: "9.19.0", checked: 10 });
    await jobs.drain();
    const list = (await (await send(ann, "GET", "/api/v1/reading-servers")).json()) as { data: { titles: number; linked: number; lastError: string | null }[] };
    expect(list.data[0]).toMatchObject({ titles: 10, linked: 2, lastError: null });

    const onPage = (await (await send(ann, "GET", `/api/v1/items/${frank.id}/reading-sources`)).json()) as { linked: { server: string; format: string; url: string; matchedBy: string }[] };
    expect(onPage.linked).toEqual([expect.objectContaining({ server: "Calibre", format: "ebook", matchedBy: "isbn", url: expect.stringMatching(/^http:\/\/books\.example\/#book_id=\d+&library_id=library&panel=book_details$/) })]);
    const holmesPage = (await (await send(ann, "GET", `/api/v1/items/${holmes.id}/reading-sources`)).json()) as { linked: { matchedBy: string; id: string }[] };
    expect(holmesPage.linked).toEqual([expect.objectContaining({ matchedBy: "title" })]);

    // Search knows: "frankenstein e-book" finds it.
    const found = (await (await send(ann, "GET", `/api/v1/items?q=${encodeURIComponent("frankenstein e-book")}`)).json()) as { data: { id: string }[] };
    expect(found.data.map((d) => d.id)).toContain(frank.id);

    // Not this book: unlinked, and the next sync doesn't link it again.
    const refused = (await (await send(ann, "DELETE", `/api/v1/items/${holmes.id}/reading-sources/${holmesPage.linked[0]!.id}`)).json()) as { linked: unknown[]; maybe: unknown[] };
    expect(refused).toEqual({ linked: [], maybe: [] });
    await send(ann, "POST", `/api/v1/reading-servers/${(list.data[0] as unknown as { id: string }).id}/sync`);
    expect(((await (await send(ann, "GET", `/api/v1/items/${holmes.id}/reading-sources`)).json()) as { linked: unknown[] }).linked).toEqual([]);

    // Scanning an ISBN: already on Calibre.
    const scan = (await (await send(ann, "GET", "/api/v1/reading-servers/titles?isbn=978-0-14-143984-6")).json()) as { data: { title: string; server: string }[] };
    expect(scan.data).toEqual([expect.objectContaining({ title: "Dracula", server: "Calibre" })]);
  });

  it("Find it on your book servers: by title words, author or ISBN; linked by hand; never another household's", async () => {
    const { ann, jobs, user } = await library();
    await send(ann, "POST", "/api/v1/reading-servers", { kind: "calibre", url: "http://books.example" });
    await jobs.drain();
    // A name matching can't link: no ISBN, other words.
    const mine = await ann.addItem({ name: "Count Dracula (my copy)" });
    type Found = { data: { id: string; title: string; server: string; linkedTo: { name: string } | null }[] };
    const search = async (q: string, u = ann) => (await (await send(u, "GET", `/api/v1/reading-servers/search?${new URLSearchParams({ q, item: mine.id })}`)).json()) as Found;
    expect((await search("dracula")).data).toEqual([expect.objectContaining({ title: "Dracula", server: "Calibre", linkedTo: null })]);
    expect((await search("STOKER")).data.map((d) => d.title)).toEqual(["Dracula"]);
    expect((await search("978-0-14-143984-6")).data.map((d) => d.title)).toEqual(["Dracula"]);
    // Not every word (another spelling): the titles with some of them, best first.
    expect((await search("dracula zebra")).data.map((d) => d.title)).toEqual(["Dracula"]);
    expect((await search("zebra giraffe")).data).toEqual([]);
    expect((await search("%")).data).toEqual([]);
    const id = (await search("dracula")).data[0]!.id;
    const linked = (await (await send(ann, "POST", `/api/v1/items/${mine.id}/reading-sources/${id}`)).json()) as { linked: { title: string; matchedBy: string }[] };
    expect(linked.linked).toEqual([expect.objectContaining({ title: "Dracula", matchedBy: "tap" })]);
    // Linked to it now: not offered for it again; for another book it says where it is.
    expect((await search("dracula")).data).toEqual([]);
    const other = await ann.addItem({ name: "Something else" });
    const elsewhere = (await (await send(ann, "GET", `/api/v1/reading-servers/search?q=dracula&item=${other.id}`)).json()) as Found;
    expect(elsewhere.data[0]!.linkedTo).toEqual(expect.objectContaining({ name: "Count Dracula (my copy)" }));
    // Another household sees none of it.
    const bob = await user("bob");
    expect(((await (await send(bob, "GET", "/api/v1/reading-servers/search?q=dracula")).json()) as Found).data).toEqual([]);
  });

  it("a book added after the sync finds its copy when its page is opened", async () => {
    const { ann, jobs } = await library();
    await send(ann, "POST", "/api/v1/reading-servers", { kind: "calibre", url: "http://books.example" });
    await jobs.drain();
    // Another edition's ISBN: the same book by title and author.
    const dracula = await ann.addItem({ name: "Dracula", brand: "Bram Stoker", barcode: "9780486411095" });
    const page = (await (await send(ann, "GET", `/api/v1/items/${dracula.id}/reading-sources`)).json()) as { linked: { title: string }[] };
    expect(page.linked).toEqual([expect.objectContaining({ title: "Dracula" })]);
  });

  it("a title gone from the server is marked so, and back when it returns", async () => {
    const { ann, jobs, replay, db } = await library();
    const frank = await ann.addItem({ name: "Frankenstein", brand: "Mary Shelley", barcode: "9780141439471" });
    const made = (await (await send(ann, "POST", "/api/v1/reading-servers", { kind: "calibre", url: "http://books.example" })).json()) as { id: string };
    await jobs.drain();
    // The server's catalog without Frankenstein (book 1).
    const rows = recorded("calibre-9.19.0");
    const search = rows.find((r) => r.path.startsWith("ajax/search/"))!;
    const ids = (JSON.parse(search.body) as { book_ids: number[] }).book_ids.filter((id) => id !== 1);
    (replay as unknown as { rows: Recorded[] }).rows = rows.map((r) =>
      r === search ? { ...r, body: JSON.stringify({ ...JSON.parse(r.body), book_ids: ids, total_num: ids.length }) } : r.path.startsWith("ajax/books/") ? { ...r, path: `ajax/books/library?ids=${ids.join(",")}` } : r,
    );
    await send(ann, "POST", `/api/v1/reading-servers/${made.id}/sync`);
    const gone = (await (await send(ann, "GET", `/api/v1/items/${frank.id}/reading-sources`)).json()) as { linked: { goneSince: string | null }[] };
    expect(gone.linked[0]!.goneSince).not.toBeNull();
    (replay as unknown as { rows: Recorded[] }).rows = rows;
    await send(ann, "POST", `/api/v1/reading-servers/${made.id}/sync`);
    const back = (await (await send(ann, "GET", `/api/v1/items/${frank.id}/reading-sources`)).json()) as { linked: { goneSince: string | null }[] };
    expect(back.linked[0]!.goneSince).toBeNull();
    void db;
  });

  it("a server that stops answering: the error on the server, the household's bell after a day", async () => {
    const env = await setup({ readingServers: new Replay(recorded("calibre-9.19.0")) });
    const ann = await env.user("ann");
    const made = (await (await send(ann, "POST", "/api/v1/reading-servers", { kind: "calibre", url: "http://books.example" })).json()) as { id: string };
    await env.jobs.drain();
    const failing = { request: async () => Promise.reject(new ReadingServerError("Couldn't reach books.example (nothing is listening there)")) };
    const { syncReadingServer } = await import("../src/lib/reading-servers");
    const dayAgo = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await syncReadingServer({ ...env.deps, readingServers: failing }, env.files, made.id, dayAgo);
    await syncReadingServer({ ...env.deps, readingServers: failing }, env.files, made.id);
    const list = (await (await send(ann, "GET", "/api/v1/reading-servers")).json()) as { data: { lastError: string }[] };
    expect(list.data[0]!.lastError).toBe("Couldn't reach books.example (nothing is listening there)");
    const bell = (await (await send(ann, "GET", "/api/v1/attention")).json()) as { data: { kind: string; title: string }[] };
    expect(bell.data).toContainEqual(expect.objectContaining({ kind: "library", title: "Ferret can't reach Calibre" }));
  });

  it("keeps the sign-in sealed and never shows it; connecting needs a writer with a real sign-in", async () => {
    const rows = recorded("kavita-0.9.1.4");
    const env = await setup({ readingServers: new Replay(rows, bySignIn((h) => h["x-api-key"] === "kavita-key")) });
    const ann = await env.user("ann");
    expect((await send(ann, "POST", "/api/v1/reading-servers", { kind: "kavita", url: "http://books.example" })).status).toBe(400); // no key
    const wrong = await send(ann, "POST", "/api/v1/reading-servers", { kind: "kavita", url: "http://books.example", key: "nope" });
    expect(wrong.status).toBe(400);
    expect(((await wrong.json()) as { error: { message: string } }).error.message).toMatch(/Kavita refused the sign-in/);
    const made = await send(ann, "POST", "/api/v1/reading-servers", { kind: "kavita", url: "http://books.example", key: "kavita-key" });
    expect(made.status).toBe(201);
    const text = JSON.stringify(await (await send(ann, "GET", "/api/v1/reading-servers")).json());
    expect(text).not.toContain("kavita-key");
    const { readingServer } = await import("../src/db/schema");
    const [row] = await env.db.select().from(readingServer);
    expect(row!.signInSealed).not.toContain("kavita-key");
    // A change without the key keeps the saved one.
    const renamed = await send(ann, "PUT", `/api/v1/reading-servers/${row!.id}`, { kind: "kavita", url: "http://books.example", name: "Our Kavita" });
    expect(await renamed.json()).toMatchObject({ name: "Our Kavita", signIn: { kind: "key" } });
    // An API key can't connect one.
    const { key } = (await (await send(ann, "POST", "/api/v1/api-keys", { name: "script" })).json()) as { key: string };
    const byKey = await env.app.request("/api/v1/reading-servers", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ kind: "calibre", url: "http://books.example" }) });
    expect(byKey.status).toBe(403);
    // Disconnecting takes its titles with it.
    expect((await send(ann, "DELETE", `/api/v1/reading-servers/${row!.id}`)).status).toBe(204);
    expect(((await (await send(ann, "GET", "/api/v1/reading-servers")).json()) as { data: unknown[] }).data).toEqual([]);
  });
});

describe("each person's own Kavita: progress and mark read", () => {
  async function kavitaHousehold() {
    const catalog = recorded("kavita-0.9.1.4");
    const person = recorded("kavita-0.9.1.4-person");
    // The household's key reads the catalog; Ann's own key reads her progress (her answers first).
    const replay = new Replay([...person, ...catalog], (m, h) => {
      if (h["x-api-key"] === "anns-key") return m.find((r) => person.includes(r) && r.status < 400) ?? m.find((r) => r.status < 400);
      if (h["x-api-key"] === "house-key") return m.find((r) => catalog.includes(r) && r.status < 400) ?? m.find((r) => r.status < 400);
      return m.find((r) => r.status >= 400) ?? (m[0] ? { ...m[0], status: 401, body: "" } : undefined);
    });
    const env = await setup({ readingServers: replay });
    const ann = await env.user("ann");
    const dracula = await ann.addItem({ name: "Dracula", brand: "Bram Stoker", barcode: "9780141439846" });
    const frank = await ann.addItem({ name: "Frankenstein", brand: "Mary Shelley", barcode: "9780141439471" });
    const server = (await (await send(ann, "POST", "/api/v1/reading-servers", { kind: "kavita", url: "http://books.example", key: "house-key" })).json()) as { id: string };
    await env.jobs.drain();
    return { ...env, replay, ann, dracula, frank, server, person };
  }
  const send = (u: TestUser, method: string, path: string, body?: unknown) => u.as(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });

  it("connects a person's own key, and brings their progress into their reading", async () => {
    const { ann, jobs, dracula, frank, server } = await kavitaHousehold();
    const wrong = await send(ann, "PUT", `/api/v1/reading-servers/${server.id}/me`, { key: "nope" });
    expect(wrong.status).toBe(400);
    const me = await send(ann, "PUT", `/api/v1/reading-servers/${server.id}/me`, { key: "anns-key" });
    expect(await me.json()).toMatchObject({ progress: true, mine: { user: "admin" } });
    await jobs.drain();
    // Dracula: 10 of 33 pages on Kavita.
    const reading = (await (await send(ann, "GET", `/api/v1/items/${dracula.id}/reading`)).json()) as { status: string; progress: { format: string; percent: number; page: number; source: string }[] };
    expect(reading.status).toBe("reading");
    expect(reading.progress).toEqual([expect.objectContaining({ format: "ebook", page: 10, source: "kavita" })]);
    expect(reading.progress[0]!.percent).toBeCloseTo(30.3, 1);
    // Frankenstein: not opened there, nothing here.
    expect(((await (await send(ann, "GET", `/api/v1/items/${frank.id}/reading`)).json()) as { status: string }).status).toBe("none");
    // Read again: the same progress changes nothing (no second read).
    await send(ann, "POST", `/api/v1/reading-servers/${server.id}/me/sync`);
    const again = (await (await send(ann, "GET", `/api/v1/items/${dracula.id}/reading`)).json()) as { reads: unknown[] };
    expect(again.reads).toHaveLength(1);
    // The Reading screen's Continue opens it in Kavita's reader, at that chapter.
    const shelves = (await (await send(ann, "GET", "/api/v1/reading")).json()) as { continue: { item: { id: string }; open?: { url: string; server: string; format: string }; keptBy?: unknown }[] };
    const open = shelves.continue.find((b) => b.item.id === dracula.id)!.open!;
    expect(open).toMatchObject({ server: "Kavita", format: "ebook" });
    expect(shelves.continue.find((b) => b.item.id === dracula.id)).toMatchObject({ keptBy: [{ id: server.id, name: "Kavita" }] });
    expect(open.url).toMatch(/^http:\/\/books\.example\/library\/\d+\/series\/\d+\/book\/\d+$/);
    // Never shown: the key.
    expect(JSON.stringify(await (await send(ann, "GET", "/api/v1/reading-servers")).json())).not.toContain("anns-key");
  });

  it("a number typed by hand stays until they read further there; the first time, a server that's further wins", async () => {
    const { ann, jobs, dracula, frank, server, person } = await kavitaHousehold();
    type Reading = { progress: { format: string; percent: number; source: string }[]; open?: { server: string } };
    const reading = async (id: string) => (await (await send(ann, "GET", `/api/v1/items/${id}/reading`)).json()) as Reading;
    // Dracula is at 30% on Kavita; Ann says 50% here first (she read on another device). Frankenstein: 10% (Kavita's 0).
    await send(ann, "PUT", `/api/v1/items/${dracula.id}/reading`, { format: "ebook", percent: 50 });
    await send(ann, "PUT", `/api/v1/reading-servers/${server.id}/me`, { key: "anns-key" });
    await jobs.drain();
    expect((await reading(dracula.id)).progress).toEqual([expect.objectContaining({ format: "ebook", percent: 50, source: "hand" })]);
    // Read again, Kavita unchanged: still hers.
    await send(ann, "POST", `/api/v1/reading-servers/${server.id}/me/sync`);
    expect((await reading(dracula.id)).progress[0]).toMatchObject({ percent: 50, source: "hand" });
    // She reads on in Kavita (20 of 33 pages): newer, so it takes over — even though it's past hers by little.
    for (const r of person) r.body = r.body.replaceAll('\"pagesRead\":10', '\"pagesRead\":20');
    await send(ann, "POST", `/api/v1/reading-servers/${server.id}/me/sync`);
    const after = await reading(dracula.id);
    expect(after.progress[0]).toMatchObject({ format: "ebook", source: "kavita" });
    expect(after.progress[0]!.percent).toBeCloseTo(60.6, 1);
    // Reading it: its page offers to carry on in Kavita.
    expect(after.open).toMatchObject({ server: "Kavita" });
    expect((await reading(frank.id)).open).toBeUndefined();
    // The Reading screen: Dracula on Continue isn't also under Recently added.
    const shelves = (await (await send(ann, "GET", "/api/v1/reading")).json()) as { continue: { item: { id: string } }[]; recent: { item: { id: string } }[] };
    expect(shelves.continue.map((b) => b.item.id)).toContain(dracula.id);
    expect(shelves.recent.map((b) => b.item.id)).toEqual([frank.id]);
  });

  it("the first time, a server that's further along than a typed number wins", async () => {
    const { ann, jobs, dracula, server } = await kavitaHousehold();
    await send(ann, "PUT", `/api/v1/items/${dracula.id}/reading`, { format: "ebook", percent: 10 });
    await send(ann, "PUT", `/api/v1/reading-servers/${server.id}/me`, { key: "anns-key" });
    await jobs.drain();
    const r = (await (await send(ann, "GET", `/api/v1/items/${dracula.id}/reading`)).json()) as { progress: { percent: number; source: string }[] };
    expect(r.progress[0]).toMatchObject({ source: "kavita" });
    expect(r.progress[0]!.percent).toBeCloseTo(30.3, 1);
  });

  it("finishing a book in Ferret marks it read on Kavita; not reading it after all marks it unread", async () => {
    const { ann, jobs, frank, server, replay } = await kavitaHousehold();
    await send(ann, "PUT", `/api/v1/reading-servers/${server.id}/me`, { key: "anns-key" });
    await jobs.drain();
    replay.calls.length = 0;
    await send(ann, "PUT", `/api/v1/items/${frank.id}/reading`, { status: "finished" });
    expect(replay.calls).toContainEqual(expect.objectContaining({ path: "api/Reader/mark-multiple-read", headers: expect.objectContaining({ "x-api-key": "anns-key" }) }));
    await send(ann, "PUT", `/api/v1/items/${frank.id}/reading`, { status: "none" });
    expect(replay.calls.map((c) => c.path)).toContain("api/Reader/mark-multiple-unread");
  });

  it("someone without their own key marks nothing there; forgetting the key keeps their reading", async () => {
    const { ann, jobs, dracula, frank, server, replay } = await kavitaHousehold();
    replay.calls.length = 0;
    await send(ann, "PUT", `/api/v1/items/${frank.id}/reading`, { status: "finished" });
    expect(replay.calls).toEqual([]);
    await send(ann, "PUT", `/api/v1/reading-servers/${server.id}/me`, { key: "anns-key" });
    await jobs.drain();
    expect((await send(ann, "DELETE", `/api/v1/reading-servers/${server.id}/me`)).status).toBe(204);
    expect(((await (await send(ann, "GET", "/api/v1/reading-servers")).json()) as { data: { mine: unknown }[] }).data[0]!.mine).toBeNull();
    expect(((await (await send(ann, "GET", `/api/v1/items/${dracula.id}/reading`)).json()) as { status: string }).status).toBe("reading");
  });
});

describe("Audiobookshelf", () => {
  async function absHousehold() {
    const catalog = recorded("audiobookshelf-2.38.0");
    const person = recorded("audiobookshelf-2.38.0-person");
    const replay = new Replay([...person, ...catalog], (m, h) => {
      const auth = h.Authorization ?? "";
      if (auth === "Bearer anns-key") return m.find((r) => person.includes(r) && r.status < 400) ?? m.find((r) => r.status < 400);
      if (auth === "Bearer house-key") return m.find((r) => catalog.includes(r) && r.status < 400) ?? m.find((r) => r.status < 400);
      if (!auth) return m.find((r) => r.status < 400); // status needs no sign-in
      return m.find((r) => r.status >= 400) ?? (m[0] ? { ...m[0], status: 401, body: "" } : undefined);
    });
    const env = await setup({ readingServers: replay });
    const ann = await env.user("ann");
    const book = await ann.addItem({ name: "The Time Machine", brand: "H. G. Wells", barcode: "9780141439976" });
    const send = (method: string, path: string, body?: unknown) => ann.as(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { ...env, replay, ann, book, send };
  }

  it("reads its book libraries, and an audiobook finds the book by ISBN with a link to listen there", async () => {
    const { jobs, book, send } = await absHousehold();
    expect((await send("POST", "/api/v1/reading-servers", { kind: "audiobookshelf", url: "http://books.example", key: "wrong" })).status).toBe(400);
    const res = await send("POST", "/api/v1/reading-servers", { kind: "audiobookshelf", url: "http://books.example", key: "house-key" });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ version: "2.38.0", checked: 1, progress: true });
    await jobs.drain();
    expect(((await (await send("GET", "/api/v1/reading-servers")).json()) as { data: { titles: number; linked: number }[] }).data[0]).toMatchObject({ titles: 1, linked: 1 });
    const copies = (await (await send("GET", `/api/v1/items/${book.id}/reading-sources`)).json()) as { linked: { format: string; matchedBy: string; url: string; server: string }[] };
    expect(copies.linked).toEqual([expect.objectContaining({ format: "audio", matchedBy: "isbn", server: "Audiobookshelf" })]);
    expect(copies.linked[0]!.url).toMatch(/^http:\/\/books\.example\/item\/[\w-]+$/);
  });

  it("brings a person's listening into their reading, and Finished it marks it finished there", async () => {
    const { jobs, book, send, replay } = await absHousehold();
    const server = (await (await send("POST", "/api/v1/reading-servers", { kind: "audiobookshelf", url: "http://books.example", key: "house-key" })).json()) as { id: string };
    await jobs.drain();
    expect(await (await send("PUT", `/api/v1/reading-servers/${server.id}/me`, { key: "anns-key" })).json()).toMatchObject({ mine: { user: "reader" } });
    await jobs.drain();
    const reading = (await (await send("GET", `/api/v1/items/${book.id}/reading`)).json()) as { status: string; progress: { format: string; percent: number; seconds: number; source: string }[] };
    expect(reading.status).toBe("reading");
    expect(reading.progress).toEqual([expect.objectContaining({ format: "audio", percent: 40, seconds: 4985, source: "audiobookshelf" })]);
    replay.calls.length = 0;
    await send("PUT", `/api/v1/items/${book.id}/reading`, { status: "finished" });
    expect(replay.calls).toContainEqual(expect.objectContaining({ path: expect.stringMatching(/^api\/me\/progress\//), headers: expect.objectContaining({ Authorization: "Bearer anns-key" }) }));
  });

  it("splits its series name into series and number", async () => {
    const { kindClient } = await import("../src/lib/reading-kinds");
    const rows = recorded("audiobookshelf-2.38.0").map((r) =>
      r.path.includes("/items?") ? { ...r, body: r.body.replace('"seriesName":""', '"seriesName":"Time Travel #2, Classics #7"') } : r,
    );
    const { sources } = await kindClient(new Replay(rows), { url: "http://books.example", allowLocal: false, kind: "audiobookshelf" }, { key: "k" }).catalog(null);
    expect(sources[0]).toMatchObject({ series: "Time Travel", position: 2, format: "audio", authors: ["H. G. Wells"] });
  });
});

it("Audiobookshelf: a title marked not finished keeps its place by time", async () => {
  const { personClient } = await import("../src/lib/reading-kinds");
  const rows = recorded("audiobookshelf-2.38.0-person").map((r) => (r.path === "api/me" && r.status === 200 ? { ...r, body: r.body.replace(/"progress": ?0\.4/, '"progress": 0') } : r));
  const me = JSON.parse(rows.find((r) => r.path === "api/me")!.body) as { mediaProgress: { libraryItemId: string; progress: number }[] };
  expect(me.mediaProgress[0]!.progress).toBe(0);
  const item = me.mediaProgress[0]!.libraryItemId;
  const client = personClient(new Replay(rows), { url: "http://books.example", allowLocal: false, kind: "audiobookshelf" }, { key: "k" })!;
  const p = (await client.progress([{ externalId: item, seriesExternalId: null }])).get(item);
  expect(p?.percent).toBeCloseTo(40, 0);
});
