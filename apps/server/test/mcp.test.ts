/** API keys (Settings → Claude & API) and the MCP server Claude talks to with them. */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { activity, member } from "../src/db/schema";
import { FakeAi, photo, setup } from "./helpers";

type User = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["user"]>>;

async function makeKey(u: User, body: Record<string, unknown> = { name: "Claude" }) {
  const res = await u.as("/api/v1/api-keys", { method: "POST", body: JSON.stringify(body) });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; key: string; start: string; readOnly: boolean; noDelete: boolean };
}

/** Calls the REST API with only an API key (no cookie). */
const withKey = (app: Awaited<ReturnType<typeof setup>>["app"], key: string) => (url: string, init: RequestInit = {}) =>
  app.request(url, {
    ...init,
    headers: {
      ...(typeof init.body === "string" ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${key}`,
      ...init.headers,
    },
  });

/** An MCP client connected in-process, the way Claude connects over HTTP. */
async function connect(app: Awaited<ReturnType<typeof setup>>["app"], key: string, mode: "auto" | "legacy" = "auto") {
  const transport = new StreamableHTTPClientTransport(new URL("http://ferret.test/mcp"), {
    fetch: async (url, init) => app.request(String(url), init),
    requestInit: { headers: { Authorization: `Bearer ${key}` } },
  });
  const client = new Client({ name: "test", version: "1.0.0" }, mode === "auto" ? { versionNegotiation: { mode } } : {});
  await client.connect(transport);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
    const text = result.content[0]!.text;
    return { isError: Boolean(result.isError), text, json: () => JSON.parse(text) };
  };
  return { client, call };
}

describe("API keys", () => {
  it("are made, listed and revoked from a signed-in session, and work on the REST API", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    await ann.addItem({ name: "Cordless drill" });

    const made = await makeKey(ann, { name: "Claude Code" });
    expect(made.key).toMatch(/^ferret_/);
    expect(made.start).toBe(made.key.slice(0, 11));

    const list = (await (await ann.as("/api/v1/api-keys")).json()) as { data: { id: string; name: string }[] };
    expect(list.data).toEqual([expect.objectContaining({ id: made.id, name: "Claude Code", readOnly: false })]);
    expect(JSON.stringify(list)).not.toContain(made.key);

    const api = withKey(app, made.key);
    const items = (await (await api("/api/v1/items")).json()) as { data: { name: string }[] };
    expect(items.data.map((i) => i.name)).toEqual(["Cordless drill"]);
    // x-api-key works too
    expect((await app.request("/api/v1/items", { headers: { "x-api-key": made.key } })).status).toBe(200);

    expect((await ann.as(`/api/v1/api-keys/${made.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await api("/api/v1/items")).status).toBe(401);
  });

  it("can't manage keys themselves, or be made through Better Auth directly", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    const { key } = await makeKey(ann);
    const api = withKey(app, key);
    expect((await api("/api/v1/api-keys")).status).toBe(403);
    expect((await api("/api/v1/api-keys", { method: "POST", body: JSON.stringify({ name: "more" }) })).status).toBe(403);
    // The plugin's own create endpoint is off: it would let a key skip the household binding.
    const direct = await ann.as("/api/auth/api-key/create", { method: "POST", body: JSON.stringify({ name: "x" }) });
    expect(direct.status).toBe(404);
    // A key is not a session for Better Auth's endpoints.
    expect(await (await api("/api/auth/get-session")).json()).toBeNull();
  });

  it("are bound to one household", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    const bob = await user("bob");
    const bobsDrill = await bob.addItem({ name: "Bob's drill" });
    const { key } = await makeKey(ann);
    const api = withKey(app, key);

    expect((await api(`/api/v1/items/${bobsDrill.id}`)).status).toBe(404);
    expect((await api("/api/v1/items", { headers: { "X-Household-Id": bob.householdId } })).status).toBe(403);
    // Bob's keys don't show up for Ann, and she can't revoke them.
    const bobs = await makeKey(bob);
    expect((await ann.as(`/api/v1/api-keys/${bobs.id}`, { method: "DELETE" })).status).toBe(404);
  });

  it("stop working when their owner leaves the household", async () => {
    const { app, db, user } = await setup();
    const ann = await user("ann");
    const { key } = await makeKey(ann);
    await db.delete(member).where(eq(member.organizationId, ann.householdId));
    expect((await withKey(app, key)("/api/v1/items")).status).toBe(403);
  });

  it("can be read-only", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    const { key, readOnly } = await makeKey(ann, { name: "Reader", readOnly: true });
    expect(readOnly).toBe(true);
    const api = withKey(app, key);
    expect((await api("/api/v1/items")).status).toBe(200);
    expect((await api("/api/v1/items", { method: "POST", body: JSON.stringify({ name: "Nope" }) })).status).toBe(403);
  });

  it("can change things but not delete them", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    const drill = await ann.addItem({ name: "Cordless drill" });
    const twin = await ann.addItem({ name: "Cordless drill" });
    const made = await makeKey(ann, { name: "Helper", noDelete: true });
    expect(made).toMatchObject({ readOnly: false, noDelete: true });
    const api = withKey(app, made.key);
    const refused = async (res: Response | Promise<Response>) => {
      const r = await res;
      expect(r.status).toBe(403);
      expect(await r.text()).toMatch(/not delete/);
    };
    // Adding and changing work.
    expect((await api("/api/v1/items", { method: "POST", body: JSON.stringify({ name: "Ladder" }) })).status).toBe(201);
    expect((await api(`/api/v1/items/${drill.id}`, { method: "PATCH", body: JSON.stringify({ brand: "Makita" }) })).status).toBe(200);
    // Putting a thing back only clears "away".
    expect((await api(`/api/v1/items/${drill.id}/away`, { method: "POST", body: JSON.stringify({ note: "In the car" }) })).status).toBe(200);
    expect((await api(`/api/v1/items/${drill.id}/away`, { method: "DELETE" })).status).toBe(200);
    // Deleting, in any of its ways, doesn't.
    await refused(api(`/api/v1/items/${drill.id}`, { method: "DELETE" }));
    await refused(api(`/api/v1/items/${drill.id}`, { method: "PATCH", body: JSON.stringify({ disposition: "sold" }) }));
    await refused(api(`/api/v1/items/${drill.id}/merge`, { method: "POST", body: JSON.stringify({ from: twin.id }) }));
    const bulk = (await (await api("/api/v1/items/bulk", { method: "POST", body: JSON.stringify({ action: "delete", ids: [twin.id] }) })).json()) as {
      done: number;
      failed: { reason: string }[];
    };
    expect(bulk).toMatchObject({ done: 0, failed: [{ reason: expect.stringMatching(/not delete/) }] });
    expect((await ann.as(`/api/v1/items/${twin.id}`)).status).toBe(200);
    expect((await ann.as(`/api/v1/items/${drill.id}`)).status).toBe(200);
    // Listed as such; read-only wins over it.
    const list = (await (await ann.as("/api/v1/api-keys")).json()) as { data: { name: string; noDelete: boolean }[] };
    expect(list.data.find((k) => k.name === "Helper")?.noDelete).toBe(true);
    expect(await makeKey(ann, { name: "Both", readOnly: true, noDelete: true })).toMatchObject({ readOnly: true, noDelete: false });
  });

  it("record changes as made via the API", async () => {
    const { app, db, user } = await setup();
    const ann = await user("ann");
    const { key } = await makeKey(ann);
    await withKey(app, key)("/api/v1/items", { method: "POST", body: JSON.stringify({ name: "Ladder" }) });
    const [row] = await db.select().from(activity).where(eq(activity.action, "item.create"));
    expect(row?.via).toBe("api");
  });

  it("reject unknown keys", async () => {
    const { app } = await setup();
    expect((await withKey(app, "ferret_not-a-real-key")("/api/v1/items")).status).toBe(401);
  });
});

describe("item updates", () => {
  it("only change the fields sent", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const it = await ann.addItem({ name: "Socks", quantity: 6, favorite: true });
    const res = await ann.as(`/api/v1/items/${it.id}`, { method: "PATCH", body: JSON.stringify({ name: "Wool socks" }) });
    expect(await res.json()).toMatchObject({ name: "Wool socks", quantity: 6, favorite: true });
  });

  it("can't point at another household's location", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const bob = await user("bob");
    const prop = (await (await bob.as("/api/v1/properties", { method: "POST", body: JSON.stringify({ name: "Bob's" }) })).json()) as { id: string };
    const loc = (await (
      await bob.as("/api/v1/locations", { method: "POST", body: JSON.stringify({ propertyId: prop.id, name: "Shed" }) })
    ).json()) as { id: string };
    const res = await ann.as("/api/v1/items", { method: "POST", body: JSON.stringify({ name: "Rake", locationId: loc.id }) });
    expect(res.status).toBe(404);
  });
});

describe("MCP server", () => {
  it("needs an API key", async () => {
    const { app } = await setup();
    const res = await app.request("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toContain("Bearer");
  });

  it("serves both protocol eras", async () => {
    const { app, user } = await setup();
    const { key } = await makeKey(await user("ann"));
    for (const mode of ["auto", "legacy"] as const) {
      const { client } = await connect(app, key, mode);
      expect(client.getProtocolEra()).toBe(mode === "auto" ? "modern" : "legacy");
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toContain("search_inventory");
    }
  });

  it("sets up places, adds and moves items, and reports their value", async () => {
    const { app, db, user } = await setup();
    const ann = await user("ann");
    const { call } = await connect(app, (await makeKey(ann)).key);

    expect((await call("save_location", { name: "Garage" })).text).toContain("no properties yet");
    const home = (await call("save_property", { name: "Maple House" })).json();
    expect(home).toMatchObject({ name: "Maple House", type: "home" });
    const garage = (await call("save_location", { name: "Garage", children: ["Shelf 1", "Shelf 2", "Shelf 3"] })).json();
    expect(garage.path).toBe("Maple House › Garage");
    expect(garage.children.map((c: { path: string }) => c.path)).toEqual([
      "Maple House › Garage › Shelf 1",
      "Maple House › Garage › Shelf 2",
      "Maple House › Garage › Shelf 3",
    ]);
    const kitchen = (await call("save_location", { name: "Kitchen" })).json();

    const drill = (
      await call("create_item", { name: "Cordless drill", brand: "DeWalt", purchasePriceCents: 12999, locationId: garage.children[1].id })
    ).json();
    expect(drill).toMatchObject({ name: "Cordless drill", location: "Maple House › Garage › Shelf 2", quantity: 1 });
    expect(drill).not.toHaveProperty("householdId");
    expect(drill).not.toHaveProperty("serialNumber"); // empty fields are left out
    await call("create_item", { name: "Stand mixer", valueCents: 30000, locationId: kitchen.id });
    await call("create_item", { name: "Mystery box" });

    const found = (await call("search_inventory", { query: "drill" })).json();
    expect(found.items[0]).toMatchObject({ id: drill.id, location: "Maple House › Garage › Shelf 2", matched: { via: "words" } });

    const inGarage = (await call("list_items", { locationId: garage.id })).json();
    expect(inGarage.items.map((i: { name: string }) => i.name)).toEqual(["Cordless drill"]);

    const moved = (await call("update_item", { id: drill.id, locationId: kitchen.id })).json();
    expect(moved.location).toBe("Maple House › Kitchen");
    const updated = (await call("update_item", { id: drill.id, serialNumber: "SN-42" })).json();
    expect(updated).toMatchObject({ serialNumber: "SN-42", brand: "DeWalt", location: "Maple House › Kitchen" });

    const tree = (await call("list_locations")).json();
    expect(tree.properties[0].locations.map((l: { name: string; itemCount: number }) => [l.name, l.itemCount])).toEqual([
      ["Garage", 0],
      ["Kitchen", 2],
    ]);
    expect(tree.unplacedItems).toBe(1);

    const report = (await call("inventory_report")).json();
    expect(report.total).toEqual({ valueCents: 42999, items: 3, itemsWithoutValue: 1 });
    expect(report.byRoom[0]).toMatchObject({ name: "Maple House › Kitchen", valueCents: 42999 });
    expect(report.mostValuable[0]).toMatchObject({ name: "Stand mixer", valueCents: 30000 });

    const item = (await call("get_item", { id: drill.id })).json();
    expect(item).toMatchObject({ name: "Cordless drill", warranties: [], attachments: [] });

    expect((await call("remove", { kind: "item", id: drill.id })).json()).toMatchObject({ removed: "item", id: drill.id, name: "Cordless drill" });
    expect((await call("get_item", { id: drill.id })).isError).toBe(true);
    // Deleted by mistake? It's in Recently deleted, and restore_item brings it back.
    expect((await call("recently_deleted")).json().items).toEqual([expect.objectContaining({ id: drill.id, name: "Cordless drill" })]);
    expect((await call("restore_item", { id: drill.id })).json()).toEqual({ restored: { id: drill.id, name: "Cordless drill" } });
    expect((await call("get_item", { id: drill.id })).json()).toMatchObject({ name: "Cordless drill" });

    const log = await db.select().from(activity).where(and(eq(activity.householdId, ann.householdId), eq(activity.via, "mcp")));
    expect(log.map((a) => a.summary)).toContain("Moved Cordless drill: Garage › Shelf 2 → Kitchen");
  });

  it("only sees the key's household", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    const bob = await user("bob");
    const secret = await bob.addItem({ name: "Bob's safe" });
    const { call } = await connect(app, (await makeKey(ann)).key);
    expect((await call("get_item", { id: secret.id })).text).toBe("Item not found");
    expect((await call("search_inventory", { query: "safe" })).json().items).toEqual([]);
    expect((await call("remove", { kind: "item", id: secret.id })).isError).toBe(true);
    expect((await bob.as(`/api/v1/items/${secret.id}`)).status).toBe(200);
  });

  it("offers a key that can't delete every tool but remove, and refuses marking gone", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    const drill = await ann.addItem({ name: "Cordless drill" });
    const full = (await (await connect(app, (await makeKey(ann)).key)).client.listTools()).tools.map((t) => t.name);
    const { client, call } = await connect(app, (await makeKey(ann, { name: "Helper", noDelete: true })).key);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(full.filter((n) => n !== "remove"));
    expect((await call("update_item", { id: drill.id, brand: "Makita" })).isError).toBe(false);
    const gone = await call("update_item", { id: drill.id, disposition: "discarded" });
    expect(gone).toMatchObject({ isError: true, text: expect.stringMatching(/not delete/) });
  });

  it("offers ready-made prompts that fit what the key may do, with places and kits to pick from", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    const home = (await (await ann.as("/api/v1/properties", { method: "POST", body: JSON.stringify({ name: "Home" }) })).json()) as { id: string };
    await ann.as("/api/v1/locations", { method: "POST", body: JSON.stringify({ name: "Living room", propertyId: home.id }) });
    await ann.addItem({ name: "Tent", tags: ["Camping"] });
    const tag = ((await (await ann.as("/api/v1/tags")).json()) as { data: { id: string; name: string }[] }).data.find((t) => t.name === "Camping")!;
    await ann.as(`/api/v1/tags/${tag.id}`, { method: "PATCH", body: JSON.stringify({ kit: true }) });

    const { client } = await connect(app, (await makeKey(ann)).key);
    const names = (await client.listPrompts()).prompts.map((p) => p.name).sort();
    expect(names).toEqual(["insurance_prep", "pack_for_a_trip", "plan_a_move", "season_prep"]);
    const prep = await client.getPrompt({ name: "insurance_prep", arguments: { place: "Living room" } });
    const text = (prep.messages[0]!.content as { text: string }).text;
    expect(text).toContain('"Living room"');
    expect(text).toMatch(/coverage_check/);
    expect(text).not.toMatch(/can only look/);
    const places = await client.complete({ ref: { type: "ref/prompt", name: "insurance_prep" }, argument: { name: "place", value: "liv" } });
    expect(places.completion.values).toEqual(["Home › Living room"]);
    const kitsFound = await client.complete({ ref: { type: "ref/prompt", name: "pack_for_a_trip" }, argument: { name: "kit", value: "" } });
    expect(kitsFound.completion.values).toEqual(["Camping"]);

    const reader = (await connect(app, (await makeKey(ann, { name: "Reader", readOnly: true })).key)).client;
    const readText = ((await reader.getPrompt({ name: "season_prep", arguments: {} })).messages[0]!.content as { text: string }).text;
    expect(readText).toMatch(/can only look things up/);
    const helper = (await connect(app, (await makeKey(ann, { name: "Helper", noDelete: true })).key)).client;
    const moveText = ((await helper.getPrompt({ name: "plan_a_move", arguments: {} })).messages[0]!.content as { text: string }).text;
    expect(moveText).toMatch(/can't remove things or mark them gone/);
  });

  it("offers a read-only key only the read tools", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    const { client } = await connect(app, (await makeKey(ann, { name: "Reader", readOnly: true })).key);
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "ask_inventory",
      "coverage_check",
      "get_item",
      "get_photo",
      "inventory_report",
      "list_recalls",
      "list_templates",
      "list_categories",
      "list_collections",
      "list_files",
      "room_scan_results",
      "list_items",
      "item_history",
      "list_loans",
      "list_locations",
      "list_maintenance",
      "list_providers",
      "list_warranties",
      "lookup_barcode",
      "paperless_inbox",
      "reading",
      "recently_deleted",
      "replacement_forecast",
      "rooms_to_review",
      "search_inventory",
      "shopping_list",
      "what_needs_attention",
    ].sort());
  });

  it("tracks maintenance: add, list what's due, mark done", async () => {
    const { app, db, user } = await setup();
    const ann = await user("ann");
    const furnace = await ann.addItem({ name: "Furnace" });
    const { call } = await connect(app, (await makeKey(ann)).key);

    const added = (await call("save_maintenance", { title: "Replace filter", itemId: furnace.id, intervalCount: 3, intervalUnit: "month", dueOn: "2020-01-01" })).json();
    expect(added).toMatchObject({ title: "Replace filter", itemName: "Furnace", repeats: "every 3 months", status: "overdue" });
    expect(added).not.toHaveProperty("intervalCount");

    const overdue = (await call("list_maintenance", { status: "overdue" })).json();
    expect(overdue.tasks.map((t: { title: string }) => t.title)).toEqual(["Replace filter"]);

    const done = (await call("complete_maintenance", { id: added.id, note: "MERV 11" })).json();
    expect(done.status).toBe("upcoming");
    expect((await call("list_maintenance", { status: "overdue" })).json().tasks).toEqual([]);
    const [entry] = await db.select().from(activity).where(eq(activity.entityId, added.id)).orderBy(activity.createdAt);
    expect(entry).toMatchObject({ via: "mcp" });

    expect((await call("save_maintenance", { title: "x", intervalCount: 2 })).isError).toBe(true);

    const plumber = (await call("save_provider", { name: "Pipe Pros", trade: "Plumber", phone: "303-555-0199" })).json();
    const flush = (await call("save_maintenance", { title: "Flush water heater", intervalCount: 1, intervalUnit: "year", providerId: plumber.id })).json();
    expect(flush).toMatchObject({ providerName: "Pipe Pros" });
    await call("complete_maintenance", { id: flush.id, costCents: 12000 });
    const { providers } = (await call("list_providers")).json();
    expect(providers[0]).toMatchObject({ name: "Pipe Pros", tasks: 1, visits: 1, spentCents: 12000 });
  });

  it("adds items from photos, then shows what the model read for the person to confirm", async () => {
    const ai = new FakeAi([{ description: "A yellow DeWalt drill.", text: "DCD771C2", name: "Cordless drill", brand: "DEWALT", model: "DCD771C2" }]);
    const { app, jobs, user } = await setup({ ai });
    const ann = await user("ann");
    const { call } = await connect(app, (await makeKey(ann)).key);
    const data = Buffer.from(await photo()).toString("base64");

    const made = (await call("add_item_from_photo", { data, filename: "drill.png" })).json();
    expect(made).toMatchObject({ name: "New item" });
    await jobs.drain();
    const item = (await call("get_item", { id: made.id })).json();
    // Suggested, not applied: the name stays until someone confirms.
    expect(item.name).toBe("New item");
    expect(item.attachments[0]).toMatchObject({ kind: "photo", analysis: "done", suggestions: { name: "Cordless drill", brand: "DEWALT" } });

    expect((await call("add_photo", { itemId: made.id, data: "bm90IGFuIGltYWdlIGF0IGFsbA==" })).text).toContain("Unsupported file type");
    expect((await call("add_photo", { itemId: made.id, data, kind: "photo" })).json()).toMatchObject({ kind: "photo", analysis: "pending" });
  });

  it("files and follows warranty claims", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    const tv = await ann.addItem({ name: "TV" });
    const w = (await (await ann.as(`/api/v1/items/${tv.id}/warranties`, { method: "POST", body: JSON.stringify({ endsOn: "2030-01-01" }) })).json()) as { id: string };
    const { call } = await connect(app, (await makeKey(ann)).key);
    const claim = (await call("save_warranty_claim", { warrantyId: w.id, problem: "Dead pixels", reference: "LG-1" })).json();
    expect(claim).toMatchObject({ status: "filed", reference: "LG-1" });
    expect((await call("save_warranty_claim", { id: claim.id, status: "denied", resolution: "Not covered" })).json()).toMatchObject({ status: "denied" });
    const got = (await call("get_item", { id: tv.id })).json();
    expect(got.warranties[0].claims[0]).toMatchObject({ problem: "Dead pixels", status: "denied", resolution: "Not covered" });
  });

  it("files items under categories and tags", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    await ann.as("/api/v1/categories/starter", { method: "POST" });
    const { call } = await connect(app, (await makeKey(ann)).key);

    const { categories } = (await call("list_categories")).json();
    const tools = categories.find((c: { name: string }) => c.name === "Tools");
    const drill = (await call("create_item", { name: "Drill", categoryId: tools.id, tags: ["Garage sale"] })).json();
    expect(drill).toMatchObject({ categoryId: tools.id, tags: ["Garage sale"] });

    const sale = (await call("list_items", { tag: "garage sale" })).json();
    expect(sale.items.map((i: { name: string }) => i.name)).toEqual(["Drill"]);
    const inTools = (await call("list_items", { categoryId: tools.id })).json();
    expect(inTools.total).toBe(1);
    const report = (await call("inventory_report")).json();
    expect(report.byCategory[0]).toMatchObject({ name: "Tools", items: 1 });
  });

  it("returns validation problems as tool errors Claude can read", async () => {
    const { app, user } = await setup();
    const { call } = await connect(app, (await makeKey(await user("ann"))).key);
    const res = await call("create_item", { name: "Ghost", locationId: "nowhere" });
    expect(res).toMatchObject({ isError: true, text: "Location not found" });
  });
});

describe("adjust_stock", () => {
  it("uses up and restocks, never below 0, in the item's stock history", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    const aa = await ann.addItem({ name: "AA batteries (4-pack)", quantity: 2 });
    const { call } = await connect(app, (await makeKey(ann)).key);
    expect((await call("adjust_stock", { id: aa.id, delta: -1, note: "TV remote" })).json()).toEqual({ quantity: 1, changedBy: -1 });
    expect((await call("adjust_stock", { id: aa.id, delta: -5 })).json()).toEqual({ quantity: 0, changedBy: -1, note: "Can't go below 0" });
    expect((await call("adjust_stock", { id: aa.id, delta: 0 })).isError).toBe(true);
    const history = (await (await ann.as(`/api/v1/items/${aa.id}/stock`)).json()) as { movements: { delta: number; via: string; note: string | null }[] };
    expect(history.movements.map((m) => [m.delta, m.via, m.note])).toEqual([[-1, "mcp", null], [-1, "mcp", "TV remote"]]);
  });

  it("puts what's on the shopping list from Amazon in the cart in one link each", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    await ann.addItem({ name: "AAA batteries", quantity: 1, minQuantity: 4, links: [{ url: "https://www.amazon.com/Some-Name/dp/b00abcdefg/ref=x" }] });
    await ann.addItem({ name: "Salt", quantity: 0, minQuantity: 1, links: [{ url: "https://www.dewalt.com/dp/B00ABCDEFG" }] });
    const shop = (await (await ann.as("/api/v1/shopping")).json()) as { items: { name: string; amazon: unknown }[] };
    expect(shop.items.map((i) => [i.name, i.amazon])).toEqual([["Salt", null], ["AAA batteries", { site: "www.amazon.com", asin: "B00ABCDEFG" }]]);
    const { call } = await connect(app, (await makeKey(ann)).key);
    expect((await call("shopping_list")).json().toBuy).toEqual([
      expect.objectContaining({ name: "Salt", amazonSearch: "https://www.amazon.com/s?k=Salt" }),
      expect.objectContaining({ name: "AAA batteries", buy: 4, amazonCart: "https://www.amazon.com/gp/aws/cart/add.html?ASIN.1=B00ABCDEFG&Quantity.1=4" }),
    ]);
    expect((await call("shopping_list")).json().toBuy[1]).not.toHaveProperty("amazonSearch");
  });

  it("offers a search on Amazon by part number until a thing has an Amazon link, on the household's Amazon", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    await ann.addItem({ name: "Drum collection bags (5-pack)", brand: "JET", model: "717531", quantity: 0, minQuantity: 1 });
    await ann.addItem({ name: "Filter", brand: "Acme", model: "Acme F-20", quantity: 0, minQuantity: 1 });
    await ann.addItem({ name: "Glue", barcode: "012345678905", quantity: 0, minQuantity: 1 });
    const searches = async () => ((await (await ann.as("/api/v1/shopping")).json()) as { items: { name: string; amazonSearch: string | null }[] }).items.map((i) => [i.name, i.amazonSearch]);
    expect(await searches()).toEqual([
      ["Drum collection bags (5-pack)", "https://www.amazon.com/s?k=JET%20717531"],
      ["Filter", "https://www.amazon.com/s?k=Acme%20F-20"],
      ["Glue", "https://www.amazon.com/s?k=012345678905"],
    ]);
    expect((await ann.as("/api/v1/household/settings", { method: "PUT", body: JSON.stringify({ currency: "GBP" }) })).status).toBe(200);
    expect((await searches())[0]![1]).toBe("https://www.amazon.co.uk/s?k=JET%20717531");
    // Euros alone say little; the time zone says France. And a household can pick its own.
    const settings = async (body: object) => (await (await ann.as("/api/v1/household/settings", { method: "PUT", body: JSON.stringify(body) })).json()) as { amazonSite: string; amazonSiteChosen: string | null };
    expect(await settings({ currency: "EUR", timeZone: "Europe/Paris" })).toMatchObject({ amazonSite: "www.amazon.fr", amazonSiteChosen: null });
    expect((await searches())[0]![1]).toBe("https://www.amazon.fr/s?k=JET%20717531");
    expect(await settings({ amazonSite: "www.amazon.de" })).toMatchObject({ amazonSite: "www.amazon.de", amazonSiteChosen: "www.amazon.de" });
    expect(await settings({ amazonSite: null })).toMatchObject({ amazonSite: "www.amazon.fr", amazonSiteChosen: null });
    expect((await ann.as("/api/v1/household/settings", { method: "PUT", body: JSON.stringify({ amazonSite: "evil.example" }) })).status).toBe(422);
  });
});

describe("where things came from", () => {
  it("records how each thing was added: the app's way, Claude, a script — and the app can't claim to be Claude", async () => {
    const { app, user } = await setup();
    const ann = await user("ann");
    const get = async (id: string) => (await (await ann.as(`/api/v1/items/${id}`)).json()) as { origin: string; originDetail: string | null; addedBy: string };

    const typed = await ann.addItem({ name: "Lamp" });
    const scanned = await ann.addItem({ name: "Batteries", origin: "scan" });
    expect(await get(typed.id)).toMatchObject({ origin: "app", originDetail: null, addedBy: "ann" });
    expect(await get(scanned.id)).toMatchObject({ origin: "scan" });
    expect((await ann.as("/api/v1/items", { method: "POST", body: JSON.stringify({ name: "Sneaky", origin: "claude" }) })).status).toBe(422);

    const key = await makeKey(ann, { name: "Inventory script" });
    const viaKey = await app.request("/api/v1/items", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key.key}` },
      body: JSON.stringify({ name: "Router", origin: "photos" }), // the key decides, not what it says
    });
    expect(await get(((await viaKey.json()) as { id: string }).id)).toMatchObject({ origin: "api", originDetail: "Inventory script" });

    const claude = await makeKey(ann, { name: "Claude Code" });
    const { call } = await connect(app, claude.key);
    const made = (await call("create_item", { name: "Kettle" })).json() as { id: string };
    expect(await get(made.id)).toMatchObject({ origin: "claude", originDetail: "Claude Code" });

    const imported = (await (
      await ann.as("/api/v1/import", { method: "POST", body: JSON.stringify({ source: "csv", name: "orders.csv", rows: [{ name: "Toaster" }] }) })
    ).json()) as { batchId: string };
    expect(imported.batchId).toBeTruthy();
    const toaster = ((await (await ann.as("/api/v1/items?q=toaster")).json()) as { data: { id: string }[] }).data[0]!;
    expect(await get(toaster.id)).toMatchObject({ origin: "spreadsheet", originDetail: "orders.csv" });

    // "Show me what Claude added": in the app's list, and Claude asking about its own work.
    const names = async (url: string) => ((await (await ann.as(url)).json()) as { data: { name: string }[] }).data.map((i) => i.name);
    expect(await names("/api/v1/items?origin=claude")).toEqual(["Kettle"]);
    expect(await names("/api/v1/items?origin=app")).toEqual(["Lamp"]);
    expect(await names("/api/v1/items?origin=claude&q=lamp")).toEqual([]);
    expect((await call("list_items", { origin: "claude" })).json().items.map((i: { name: string }) => i.name)).toEqual(["Kettle"]);
  });
});

describe("MCP reading", () => {
  it("reading and set_reading: the person's own; a read-only key (a viewer's always is) only reads", async () => {
    const { app, db, user } = await setup();
    const ann = await user("ann");
    const bob = await user("bob");
    const book = await ann.addItem({ name: "Dune", brand: "Frank Herbert", barcode: "9780441172719" });
    const { call, client } = await connect(app, (await makeKey(ann)).key);
    expect((await call("set_reading", { itemId: book.id, format: "audio", percent: 30 })).json()).toMatchObject({ status: "reading", progress: [{ format: "audio", percent: 30 }] });
    expect((await call("reading")).json().reading).toMatchObject([{ id: book.id, name: "Dune", by: "Frank Herbert", percent: 30, format: "audio" }]);
    await call("set_reading", { itemId: book.id, status: "finished", on: "2026-02-03" });
    expect((await call("reading", { itemId: book.id })).json()).toMatchObject({ status: "finished", timesRead: 1, reads: [{ format: "audio", finishedOn: "2026-02-03" }] });
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(expect.arrayContaining(["reading", "set_reading"]));

    const reader = (await connect(app, (await makeKey(ann, { name: "Reader", readOnly: true })).key)).client;
    const readerTools = (await reader.listTools()).tools.map((t) => t.name);
    expect(readerTools).toContain("reading");
    expect(readerTools).not.toContain("set_reading");

    // Bob, a viewer in Ann's household, with a key there: it reads (he keeps his reading in the app).
    const bobId = (await db.query.user.findFirst({ where: (u, { eq }) => eq(u.name, "bob") }))!.id;
    await db.insert(member).values({ id: crypto.randomUUID(), organizationId: ann.householdId, userId: bobId, role: "viewer", createdAt: new Date() });
    const bobKey = (await (await bob.as("/api/v1/api-keys", { method: "POST", headers: { "x-household-id": ann.householdId }, body: JSON.stringify({ name: "Bob's Claude" }) })).json()) as { key: string };
    const viewer = await connect(app, bobKey.key);
    const viewerTools = (await viewer.client.listTools()).tools.map((t) => t.name);
    expect(viewerTools).toContain("reading");
    expect(viewerTools).not.toContain("set_reading");
    await bob.as(`/api/v1/items/${book.id}/reading`, { method: "PUT", headers: { "x-household-id": ann.householdId }, body: JSON.stringify({ status: "reading" }) });
    expect((await call("reading", { itemId: book.id })).json().household).toMatchObject([{ name: "bob", status: "reading" }]);
  });
});
