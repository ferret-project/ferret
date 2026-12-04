/**
 * /api/v1/reading-servers — the household's e-book, comic and audiobook servers (lib/reading-servers.ts). Connecting
 * one (its address and sign-in) is for writers with a real sign-in; everyone in the household sees the list (never a
 * sign-in).
 */
import { readingServerInput, readingServerMeInput } from "@ferret/shared";
import { Hono } from "hono";
import { type AppEnv, body, callerOf, requireHousehold, requireOwnWriter, requireSession, requireUser, requireWriter } from "../lib/context";
import { connectMine, forgetMine, listReadingServers, removeReadingServer, saveReadingServer, sourcesForIsbn, syncProgress, syncReadingServer, searchSources } from "../lib/reading-servers";
import { notFound } from "../lib/inventory";
import { isServerAdmin } from "../lib/server-admin";

export const readingServers = new Hono<AppEnv>();
readingServers.use(requireUser, requireHousehold);

const manager = (c: Parameters<typeof callerOf>[0]) => ({ ...callerOf(c), files: c.var.files });

/** Whether this server can connect to reading servers (and to its own network, for this person), and the household's. */
readingServers.get("/", async (c) =>
  c.json({
    available: Boolean(c.var.deps.readingServers),
    local: await isServerAdmin(c.var.db, c.var.user.id),
    data: await listReadingServers(manager(c)),
  }),
);
readingServers.post("/", requireSession, requireWriter, async (c) => c.json(await saveReadingServer(manager(c), await body(c.req.raw, readingServerInput)), 201));
readingServers.put("/:id", requireSession, requireWriter, async (c) => c.json(await saveReadingServer(manager(c), await body(c.req.raw, readingServerInput), c.req.param("id"))));
readingServers.delete("/:id", requireSession, requireWriter, async (c) => {
  await removeReadingServer(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});
readingServers.post("/:id/sync", requireWriter, async (c) => {
  const v = manager(c);
  const id = c.req.param("id");
  if (!(await listReadingServers(v)).some((s) => s.id === id)) throw notFound("Reading server");
  const result = await syncReadingServer(c.var.deps, c.var.files, id);
  return c.json({ ...result, server: (await listReadingServers(v)).find((s) => s.id === id) });
});
/** "Find it on your book servers": titles by words of their title or author (`?q=`), leaving out `?item=`'s own. */
readingServers.get("/search", async (c) => c.json({ data: await searchSources(callerOf(c), c.req.query("q") ?? "", c.req.query("item") || undefined) }));
/** Scanning an ISBN: the household's titles with it ("Already on Kavita as an EPUB"). */
readingServers.get("/titles", async (c) => c.json({ data: await sourcesForIsbn(callerOf(c), c.req.query("isbn") ?? "") }));
/** The person's own account there (Kavita): their key, for their progress and "mark read". Their own: viewers too. */
readingServers.put("/:id/me", requireSession, requireOwnWriter, async (c) => c.json(await connectMine(manager(c), c.req.param("id"), (await body(c.req.raw, readingServerMeInput)).key)));
readingServers.delete("/:id/me", requireSession, requireOwnWriter, async (c) => {
  await forgetMine(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});
readingServers.post("/:id/me/sync", requireOwnWriter, async (c) => {
  const v = manager(c);
  const id = c.req.param("id");
  const result = await syncProgress(c.var.deps, c.var.files, id, v.userId);
  const server = (await listReadingServers(v)).find((s) => s.id === id);
  if (!server) throw notFound("Reading server");
  return c.json({ ...result, server });
});
