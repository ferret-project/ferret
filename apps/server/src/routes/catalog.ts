/** /api/v1/categories, /api/v1/tags and /api/v1/templates — thin; see lib/catalog.ts and lib/templates.ts. */
import { type SeriesSource, categoryInput, categoryPatch, collectionInput, collectionPatch, collectionSeriesInput, seriesSources, seriesWantInput, tagPatch, templateInput, templatePatch } from "@ferret/shared";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import * as svc from "../lib/catalog";
import * as templates from "../lib/templates";
import * as collections from "../lib/collections";
import * as series from "../lib/series";
import { type AppEnv, body, callerOf, requireHousehold, requireUser, requireWriter } from "../lib/context";

export const catalog = new Hono<AppEnv>();
catalog.use("/categories/*", requireUser, requireHousehold);
catalog.use("/categories", requireUser, requireHousehold);
catalog.use("/tags/*", requireUser, requireHousehold);
catalog.use("/tags", requireUser, requireHousehold);
catalog.use("/templates/*", requireUser, requireHousehold);
catalog.use("/templates", requireUser, requireHousehold);
catalog.use("/collections/*", requireUser, requireHousehold);
catalog.use("/collections", requireUser, requireHousehold);

/** Every category as a tree, with paths, extra fields and item counts. */
catalog.get("/categories", async (c) => c.json({ data: await svc.categoryTree(callerOf(c)) }));

catalog.post("/categories", requireWriter, async (c) =>
  c.json(await svc.createCategory(callerOf(c), await body(c.req.raw, categoryInput)), 201),
);

/** A starting set (Appliances, Electronics, Tools…) for a household with no categories yet. */
catalog.post("/categories/starter", requireWriter, async (c) => c.json({ data: await svc.addStarterCategories(callerOf(c)) }, 201));

catalog.patch("/categories/:id", requireWriter, async (c) =>
  c.json(await svc.updateCategory(callerOf(c), c.req.param("id"), await body(c.req.raw, categoryPatch))),
);

/** Its subcategories and items move up to its parent. */
catalog.delete("/categories/:id", requireWriter, async (c) => {
  await svc.deleteCategory(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});

/** Every tag, with how many items carry it. */
catalog.get("/tags", async (c) => c.json({ data: await svc.listTags(callerOf(c)) }));

/** Rename (onto an existing tag = merge), or use it as a kit. */
catalog.patch("/tags/:id", requireWriter, async (c) => {
  const v = callerOf(c);
  const { name, kit } = await body(c.req.raw, tagPatch);
  let id = c.req.param("id");
  let out = undefined as Awaited<ReturnType<typeof svc.renameTag>> | undefined;
  if (name) {
    out = await svc.renameTag(v, id, name);
    id = out?.id ?? id;
  }
  if (kit !== undefined) out = await svc.setTagKit(v, id, kit);
  if (!out) throw new HTTPException(400, { message: "Nothing to change" });
  return c.json(out);
});

catalog.delete("/tags/:id", requireWriter, async (c) => {
  await svc.deleteTag(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});

// ── Item templates ─────────────────────────────────────────────────────────
catalog.get("/templates", async (c) => c.json({ data: await templates.listTemplates(callerOf(c)) }));
catalog.post("/templates", requireWriter, async (c) => c.json(await templates.createTemplate(callerOf(c), await body(c.req.raw, templateInput)), 201));
/** Coin, trading card, doll, toy, comic, stamp, record, LEGO — the ones the household doesn't have yet. */
catalog.post("/templates/starter", requireWriter, async (c) => c.json({ data: await templates.addStarterTemplates(callerOf(c)) }, 201));
catalog.get("/templates/:id", async (c) => c.json(await templates.getTemplate(callerOf(c), c.req.param("id"))));
catalog.patch("/templates/:id", requireWriter, async (c) =>
  c.json(await templates.updateTemplate(callerOf(c), c.req.param("id"), await body(c.req.raw, templatePatch))),
);
catalog.delete("/templates/:id", requireWriter, async (c) => {
  await templates.deleteTemplate(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});

// ── Collections (the things in one: GET /items?collectionId=…&wanted=include) ─────────────────────────────
catalog.get("/collections", async (c) => c.json({ data: await collections.listCollections(callerOf(c)) }));
catalog.post("/collections", requireWriter, async (c) => c.json(await collections.createCollection(callerOf(c), await body(c.req.raw, collectionInput)), 201));
// A collection that's a series in Hardcover or Comic Vine (lib/series.ts).
catalog.get("/collections/:id/series", async (c) => {
  const view = await series.collectionSeries(callerOf(c), c.var.config.FILES_KEY, c.req.param("id"));
  // Things typed in by hand get their volume's ISBN (so the barcode look-up brings covers) — when the person may write.
  if (c.var.role !== "viewer" && !c.var.apiKey?.readOnly) await series.fillIsbns(callerOf(c), view);
  return c.json(view);
});
catalog.get("/collections/:id/series/search", async (c) => {
  const source = seriesSources.includes(c.req.query("source") as SeriesSource) ? (c.req.query("source") as SeriesSource) : "hardcover";
  await collections.getCollection(callerOf(c), c.req.param("id"));
  return c.json({ data: await series.findSeries(callerOf(c), c.var.config.FILES_KEY, source, (c.req.query("q") ?? "").slice(0, 200)) });
});
catalog.put("/collections/:id/series", requireWriter, async (c) =>
  c.json(await series.setCollectionSeries(callerOf(c), c.var.config.FILES_KEY, c.req.param("id"), await body(c.req.raw, collectionSeriesInput))),
);
catalog.delete("/collections/:id/series", requireWriter, async (c) => {
  await series.clearCollectionSeries(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});
catalog.post("/collections/:id/series/want", requireWriter, async (c) =>
  c.json(await series.wantVolume(callerOf(c), c.var.config.FILES_KEY, c.req.param("id"), (await body(c.req.raw, seriesWantInput)).position), 201),
);
catalog.post("/collections/:id/series/seen", requireWriter, async (c) => {
  await series.seen(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});
catalog.get("/collections/:id", async (c) => c.json(await collections.getCollection(callerOf(c), c.req.param("id"))));
catalog.patch("/collections/:id", requireWriter, async (c) =>
  c.json(await collections.updateCollection(callerOf(c), c.req.param("id"), await body(c.req.raw, collectionPatch))),
);
/** Its owned things stay (out of it); its want list goes to Recently deleted. */
catalog.delete("/collections/:id", requireWriter, async (c) => {
  await collections.deleteCollection(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});
