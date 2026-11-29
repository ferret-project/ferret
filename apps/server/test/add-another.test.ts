/** "Add another like this" bringing the first one's photos and documents along: the same stored files, not copies. */
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { attachment } from "../src/db/schema";
import { purgeDeleted } from "../src/lib/trash";
import { pdf, photo, setup } from "./helpers";

const json = async <T>(r: Response | Promise<Response>) => (await (await r).json()) as T;
const post = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("add another like this", () => {
  it("brings its photos and documents as the same stored files, in its photo order, counted once", async () => {
    const { user, db, deps, files } = await setup();
    const pat = await user("pat");
    const drive = await pat.addItem({ name: "Hard drive", brand: "WD", model: "Red 8TB" });
    const box = await pat.upload(drive.id, await photo(), "box.jpg");
    const label = await pat.upload(drive.id, await photo(), "label.jpg");
    await pat.upload(drive.id, pdf("invoice"), "invoice.pdf", "document");
    await pat.upload(drive.id, pdf("manual"), "manual.pdf", "document");
    await pat.as(`/api/v1/attachments/${label.id}/main`, { method: "POST" });
    const usage = async () => (await json<{ fileBytes: { used: number } }>(pat.as("/api/v1/plan"))).fileBytes.used;
    const before = await usage();

    const res = await pat.as("/api/v1/items", post({ name: "Hard drive", brand: "WD", model: "Red 8TB", copyFilesFrom: { itemId: drive.id } }));
    expect(res.status).toBe(201);
    const second = (await res.json()) as { id: string };
    const copies = await pat.attachments(second.id);
    expect(copies.map((a) => a.filename)).toEqual(expect.arrayContaining(["label.jpg", "box.jpg", "invoice.pdf", "manual.pdf"]));
    expect(copies).toHaveLength(4);
    // The same picture in lists: the main photo first.
    const listed = (await json<{ data: { id: string; photoId: string | null }[] }>(pat.as("/api/v1/items"))).data.find((i) => i.id === second.id)!;
    expect(listed.photoId).toBe(copies.find((a) => a.filename === "label.jpg")!.id);
    expect(copies.filter((a) => a.kind === "photo").map((a) => a.filename)).toEqual(["label.jpg", "box.jpg"]);

    // Stored once, counted once, and each opens.
    const rows = await db.select().from(attachment).where(eq(attachment.householdId, pat.householdId));
    expect(rows).toHaveLength(8);
    expect(new Set(rows.map((r) => r.blobKey)).size).toBe(4);
    expect(await usage()).toBe(before);
    for (const a of copies) expect((await pat.as(`/api/v1/attachments/${a.id}/content`)).status).toBe(200);

    // The first one deleted and purged: the second keeps its files.
    await pat.as(`/api/v1/items/${drive.id}`, { method: "DELETE" });
    await purgeDeleted({ db, deps, files }, Date.now() + 31 * 24 * 60 * 60 * 1000);
    for (const a of copies) expect((await pat.as(`/api/v1/attachments/${a.id}/content`)).status).toBe(200);
    expect(box.id).not.toBe(copies.find((a) => a.filename === "box.jpg")!.id);
  });

  it("brings only the kinds asked for", async () => {
    const { user } = await setup();
    const pat = await user("pat");
    const drill = await pat.addItem({ name: "Battery" });
    await pat.upload(drill.id, await photo(), "battery.jpg");
    await pat.upload(drill.id, pdf("manual"), "manual.pdf", "document");
    const docsOnly = await json<{ id: string }>(pat.as("/api/v1/items", post({ name: "Battery", copyFilesFrom: { itemId: drill.id, kinds: ["document"] } })));
    expect((await pat.attachments(docsOnly.id)).map((a) => a.filename)).toEqual(["manual.pdf"]);
    const none = await json<{ id: string }>(pat.as("/api/v1/items", post({ name: "Battery", copyFilesFrom: { itemId: drill.id, kinds: [] } })));
    expect(await pat.attachments(none.id)).toEqual([]);
  });

  it("only from a thing in the same household", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const bob = await user("bob");
    const lamp = await ann.addItem({ name: "Lamp" });
    await ann.upload(lamp.id, pdf("manual"), "manual.pdf", "document");
    const res = await bob.as("/api/v1/items", post({ name: "Lamp", copyFilesFrom: { itemId: lamp.id } }));
    expect(res.status).toBe(404);
    // Nothing made.
    expect((await json<{ data: unknown[] }>(bob.as("/api/v1/items"))).data).toEqual([]);
  });
});
