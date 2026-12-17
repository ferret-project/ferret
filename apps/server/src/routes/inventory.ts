/**
 * /api/v1 — the public REST API. Thin: the work happens in lib/inventory.ts,
 * which the MCP tools call too, so the app and Claude always agree.
 * Accepts a session cookie or an API key (see lib/context.ts).
 */
import { itemReadingSources, linkSource, markOnServers, refreshMyProgress, refuseSource } from "../lib/reading-servers";
import { recentlyViewed, recordView } from "../lib/recently-viewed";
import { getDashboardLayout, setDashboardLayout } from "../lib/dashboard-layout";
import { getSetup, setSetup } from "../lib/setup";
import { musicLookupsOn } from "../lib/products";
import { cardGamesOn, cardReadsAvailable } from "../lib/cards";
import { collectiblesOn } from "../lib/collectibles";
import { gradingOn } from "../lib/graded";
import { householdSummary } from "../lib/summary";
import { addItemVideo, canSearchVideos, itemVideosOf, removeItemVideo } from "../lib/videos";
import { PHOTO_ORDER } from "../lib/photo-order";
import * as usage from "../lib/usage";
import { fileOwnerQuery, usageReadingInput, itemsBulk, reviewItemBody, repairInput, repairPatch, itemNoteInput, itemNotePatch,
  askInput,
  languageInput,
  dismissPartInput,
  itemFindQuery,
  type AttachmentKind,
  attachmentKinds,
  itemInput,
  taskVideoInput,
  itemPatch,
  listQuery,
  locationInput,
  locationPatch,
  propertyInput,
  propertyPatch,
  warrantyInput,
  warrantyPatch,
  dashboardLayout,
  setupInput,
  sheetPartsFrom,
  awayInput,
  kitPackInput,
  kitUnpackInput,
  kitCheckedInput,
  readingInput,
  readPatch,
} from "@ferret/shared";
import { and, eq, isNull } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { attachment, item, user, warranty } from "../db/schema";
import { dismissSuggestedPart, itemParts } from "../lib/parts";
import { countEvent } from "../lib/analytics";
import { type AppEnv, body, callerOf, householdAccess, requireHousehold, requireSession, requireOwnWriter, requireUser, requireWriter } from "../lib/context";
import { languageOf, setLanguage } from "../lib/language";
import * as svc from "../lib/inventory";
import { ownLabelsOf } from "../lib/own-labels";
import { itemDetail } from "../lib/item-detail";
import { itemExport, itemPdf, itemSheet } from "../lib/item-sheet";
import { roomScansAvailable } from "../lib/room-scans";
import { itemChanged, logActivity, withStatus } from "../lib/inventory";
import { categoryDescendants, findTag } from "../lib/catalog";
import { addAttachment, analyzeAgain, attachmentFields, listFiles, removeFile, searchFiles, setMainPhoto } from "../lib/attachments";
import { sniffContentType } from "../lib/sniff";
import { isServerAdmin } from "../lib/server-admin";
import { itemHistory } from "../lib/history";
import { addItemNote, deleteItemNote, itemLife, updateItemNote } from "../lib/life";
import { markMissing, markSeen } from "../lib/sightings";
import { markAway, markBack } from "../lib/away";
import { getKit, kitChecked, listKits, packKit, unpackKit } from "../lib/kits";
import { deleteRead, editRead, getReading, readingShelves, setReading } from "../lib/reading";
import { itemLifespan, replacementForecast } from "../lib/lifespans";
import * as repairs from "../lib/repairs";
import { repairGuideFor } from "../lib/repair-guides";
import { homeAssistantLink } from "../lib/home-assistant";
import { checkInReview, finishRoomReview, getRoomReview, roomsToReview, startRoomReview } from "../lib/room-reviews";
import * as warranties from "../lib/warranties";

export const inventory = new Hono<AppEnv>();

inventory.get("/me", requireUser, async (c) => {
  const activeHouseholdId = c.var.apiKey?.householdId ?? c.var.session?.activeOrganizationId ?? null;
  return c.json({
    user: c.var.user,
    activeHouseholdId,
    /** That household, your role in it, whether this sign-in may change things (a read-only key or app, a viewer), and
     *  remove them (a key or app can be allowed to add and change only). */
    household: await householdAccess(c.var.db, c.var.user.id, activeHouseholdId, c.var.apiKey?.readOnly ?? false, c.var.apiKey?.noDelete ?? false),
    /** The server admin sees Settings → Server (backups). */
    serverAdmin: await isServerAdmin(c.var.db, c.var.user.id),
    /** The language Ferret writes to them in (emails, push); null = not chosen (English). */
    language: await languageOf(c.var.db, c.var.user.id),
    /** What this server can do that depends on how it runs (the app hides what it can't). */
    features: { fromWeb: Boolean(c.var.deps.downloader), homeAssistant: Boolean(c.var.deps.homeAssistant), roomScan: roomScansAvailable(c.var.deps, c.var.config.DEMO),
      // The AI helpers that read words (sorting imports, filters from words, estimates, typical upkeep), and speech to text.
      textAi: Boolean(c.var.deps.chat ?? c.var.deps.ai),
      speech: Boolean(c.var.deps.speech),
      // How-to videos can be searched for on YouTube from Ferret (a YouTube key; pasting a link always works).
      videoSearch: canSearchVideos(c.var.deps),
      // A household can connect its Paperless-ngx (lib/paperless.ts).
      paperless: Boolean(c.var.deps.paperless),
      // "Scan music": CDs and records looked up on MusicBrainz (the server admin switches it on).
      music: await musicLookupsOn(c.var.deps),
      // "Scan cards": the games whose cards can be looked up, and whether a photo can be read (else they're typed).
      cards: await cardGamesOn(c.var.deps),
      cardPhotos: cardReadsAvailable(c.var.deps),
      // LEGO sets, coins and comics: the collector catalogs whose key the server admin saved (photos read like cards').
      collectibles: await collectiblesOn(c.var.deps),
      // Graded coins and cards: the grading services with a key (PCGS, PSA).
      graded: await gradingOn(c.var.deps),
      // Photos read by the vision model (an unread one offers "Analyze").
      photoAi: Boolean(c.var.deps.ai && c.var.deps.images && c.var.deps.jobs),
      // Receipts can be read before adding (+ Add → From a receipt, lib/inbox.ts): photos of them by the vision model,
      // PDFs by docling or their own text, with a model to read the products.
      receiptAi: Boolean(c.var.deps.jobs && ((c.var.deps.ai && c.var.deps.images) || ((c.var.deps.documents || c.var.deps.pdfPages) && (c.var.deps.chat ?? c.var.deps.ai)))),
    },
  });
});

/** Your language, for what Ferret sends you (the app saves it when you pick one). A real sign-in: a person's setting. */
inventory.put("/me/language", requireUser, requireSession, async (c) => {
  const { language } = await body(c.req.raw, languageInput);
  await setLanguage(c.var.db, c.var.user.id, language === "en" ? null : language);
  return c.json({ language: language === "en" ? null : language });
});

inventory.use("/properties/*", requireUser, requireHousehold);
inventory.use("/properties", requireUser, requireHousehold);
inventory.use("/locations/*", requireUser, requireHousehold);
inventory.use("/locations", requireUser, requireHousehold);
inventory.use("/items/*", requireUser, requireHousehold);
inventory.use("/items", requireUser, requireHousehold);
inventory.use("/attachments/*", requireUser, requireHousehold);
inventory.use("/usage/*", requireUser, requireHousehold);
inventory.use("/room-reviews/*", requireUser, requireHousehold);
inventory.use("/room-reviews", requireUser, requireHousehold);
inventory.use("/kits/*", requireUser, requireHousehold);
inventory.use("/kits", requireUser, requireHousehold);
inventory.use("/reading", requireUser, requireHousehold);
inventory.use("/replacements", requireUser, requireHousehold);
inventory.use("/recently-viewed", requireUser, requireHousehold);
inventory.use("/dashboard-layout", requireUser, requireHousehold);
inventory.use("/setup", requireUser, requireHousehold);
inventory.use("/repairs/*", requireUser, requireHousehold);
inventory.use("/item-notes/*", requireUser, requireHousehold);
inventory.use("/warranties/*", requireUser, requireHousehold);
inventory.use("/warranties", requireUser, requireHousehold);

// ── Properties ──────────────────────────────────────────────────────────────
inventory.get("/properties", async (c) => c.json({ data: await svc.listProperties(callerOf(c)) }));

inventory.post("/properties", requireWriter, async (c) => {
  const input = await body(c.req.raw, propertyInput);
  return c.json(await svc.createProperty(callerOf(c), input), 201);
});

inventory.patch("/properties/:id", requireWriter, async (c) => {
  const input = await body(c.req.raw, propertyPatch);
  return c.json(await svc.updateProperty(callerOf(c), c.req.param("id"), input));
});

/** Only an empty property can go (409 while items are kept in it). */
inventory.delete("/properties/:id", requireWriter, async (c) => {
  await svc.deleteProperty(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});

/** A map picture of the property's address (PNG); ?scheme=dark for dark mode. */
inventory.get("/properties/:id/map", async (c) => {
  const bytes = await svc.propertyMap(callerOf(c), c.req.param("id"), c.req.query("scheme") === "dark" ? "dark" : "light");
  return c.body(bytes, 200, { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" });
});

// ── Locations ───────────────────────────────────────────────────────────────
inventory.get("/locations", async (c) =>
  c.json({ data: await svc.listLocations(callerOf(c), c.req.query("propertyId") || undefined) }),
);

/** Every property with its locations nested, and item counts — the Places screen. */
inventory.get("/locations/tree", async (c) => c.json(await svc.locationTree(callerOf(c))));

inventory.post("/locations", requireWriter, async (c) => {
  const input = await body(c.req.raw, locationInput);
  return c.json(await svc.createLocation(callerOf(c), input), 201);
});

/** Rename or move a location. Items anywhere below it are re-indexed (their location path changed). */
inventory.patch("/locations/:id", requireWriter, async (c) => {
  const input = await body(c.req.raw, locationPatch);
  return c.json(await svc.updateLocation(callerOf(c), c.req.param("id"), input));
});

/** Only an empty location can go (409 while items are kept anywhere inside it). */
inventory.delete("/locations/:id", requireWriter, async (c) => {
  await svc.deleteLocation(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});

// ── Items ───────────────────────────────────────────────────────────────────
inventory.get("/items", async (c) => {
  const { q, locationId, barcode, missing, categoryId, tag, containerItemId, topLevel, boxes, gone, collectionId, wanted, judge, documents, origin, notScannedSince, notSeenSince, misplaced, minWorth, maxWorth, boughtFrom, boughtTo, fold, sort, dir, limit, offset } = listQuery.parse(c.req.query());
  const v = callerOf(c);
  // A location or category includes everything nested inside it ("what's in the garage?").
  const tagged = tag ? await findTag(v, tag) : undefined;
  if (tag && !tagged) return c.json({ data: [], total: 0, limit, offset });
  const filter = {
    locationIds: locationId ? await svc.descendants(v, locationId) : undefined,
    categoryIds: categoryId ? await categoryDescendants(v, categoryId) : undefined,
    tagId: tagged?.id,
    containerItemId,
    topLevel: topLevel === "true",
    boxes: boxes === "true",
    barcode,
    missing,
    gone,
    collectionId,
    wanted,
    origin,
    notScannedSince,
    notSeenSince,
    misplaced,
    minWorthCents: minWorth,
    maxWorthCents: maxWorth,
    boughtFrom,
    boughtTo,
  };
  // A search the app checks twice (judge=later, then judge=now) is counted once.
  if (q && judge !== "now") countEvent(v.deps, "search");
  const page = q ? await svc.searchItems(v, q, filter, limit, judge === "later" ? "hold" : "now", { documents }) : await svc.listItems(v, filter, { limit, offset, sort, dir, fold: fold ? { except: categoryId } : undefined });
  return c.json({ ...page, data: await svc.asListing(v, page.data) });
});

/** The Overview screen: value, warranties to act on, what's missing, recent changes. */
inventory.get("/overview", requireUser, requireHousehold, async (c) => c.json(await svc.overview(callerOf(c))));
/** For home dashboards (Heimdall, Homepage…): counts and the total only (lib/summary.ts). */
inventory.get("/summary", requireUser, requireHousehold, async (c) => c.json(await householdSummary(callerOf(c))));

/** Ask Ferret: a question answered from the household's own items and documents, with sources. */
inventory.post("/ask", requireUser, requireHousehold, async (c) => {
  const { question } = await body(c.req.raw, askInput);
  return c.json(await svc.ask(callerOf(c), question));
});

/** Everything that happened to it, newest first: ?limit= (≤100, 30) &offset=. */
/** Maintenance by use: an item's readings (odometer, hour meter), and logging one. */
inventory.get("/items/:id/usage", async (c) => c.json(await usage.usageSummary(callerOf(c), c.req.param("id"))));
inventory.post("/items/:id/usage", requireWriter, async (c) =>
  c.json(await usage.addReading(callerOf(c), c.req.param("id"), await body(c.req.raw, usageReadingInput)), 201),
);
inventory.delete("/usage/:id", requireWriter, async (c) => {
  await usage.deleteReading(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});

/** A thing's parts and supplies, and the ones its manuals list that it doesn't have yet. */
inventory.get("/items/:id/parts", async (c) => c.json(await itemParts(callerOf(c), c.req.param("id"))));

/** A part a manual suggested isn't wanted. */
inventory.post("/items/:id/parts/dismiss", requireWriter, async (c) => {
  await dismissSuggestedPart(callerOf(c), c.req.param("id"), await body(c.req.raw, dismissPartInput));
  return c.body(null, 204);
});

/** Search inside one item: the passages of its documents, photos' text, warranties and notes that have the words. */
inventory.get("/items/:id/find", async (c) => {
  const { q } = itemFindQuery.parse(c.req.query());
  return c.json(await svc.findInOneItem(callerOf(c), c.req.param("id"), q));
});

/** Ask about one item: answered from its own documents and details, with citations. */
inventory.post("/items/:id/ask", async (c) => {
  const { question } = await body(c.req.raw, askInput);
  return c.json(await svc.askItem(callerOf(c), c.req.param("id"), question));
});

// ── Keeping track: last seen, can't find, room reviews (lib/sightings.ts, lib/room-reviews.ts) ─────────────
/** "Still here" (or found it): seen now — a box with everything in it. */
inventory.post("/items/:id/seen", requireWriter, async (c) => {
  const v = callerOf(c);
  const confirmed = await markSeen(v, c.req.param("id"));
  return c.json({ confirmed });
});
/** "Can't find it": missing until it's seen again or given up as lost. */
inventory.post("/items/:id/missing", requireWriter, async (c) => {
  await markMissing(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});
// ── Away and kits (lib/away.ts, lib/kits.ts) ────────────────────────────────────────────────────────────
/** Not where it belongs right now ("in the car") — a box with everything in it. */
inventory.post("/items/:id/away", requireWriter, async (c) => {
  const { note } = await body(c.req.raw, awayInput);
  return c.json({ away: await markAway(callerOf(c), c.req.param("id"), note ?? null) });
});
/** Put back: where it belongs again. */
inventory.delete("/items/:id/away", requireWriter, async (c) => c.json({ back: await markBack(callerOf(c), c.req.param("id")) }));
inventory.get("/kits", async (c) => c.json({ data: await listKits(callerOf(c)) }));
inventory.get("/kits/:id", async (c) => c.json(await getKit(callerOf(c), c.req.param("id"))));
inventory.post("/kits/:id/pack", requireWriter, async (c) => c.json(await packKit(callerOf(c), c.req.param("id"), await body(c.req.raw, kitPackInput))));
inventory.post("/kits/:id/unpack", requireWriter, async (c) => c.json(await unpackKit(callerOf(c), c.req.param("id"), await body(c.req.raw, kitUnpackInput))));
inventory.post("/kits/:id/checked", requireWriter, async (c) => c.json(await kitChecked(callerOf(c), c.req.param("id"), await body(c.req.raw, kitCheckedInput))));
// ── Reading (lib/reading.ts): each person's own — viewers too, read-only keys not ────────────────────────────
inventory.get("/reading", async (c) => {
  // The person's progress on their own book servers, read again in the background if it's been a while.
  await refreshMyProgress(callerOf(c)).catch(() => {});
  return c.json(await readingShelves(callerOf(c)));
});
inventory.get("/items/:id/reading", async (c) => c.json(await getReading(callerOf(c), c.req.param("id"))));
inventory.put("/items/:id/reading", requireOwnWriter, async (c) => {
  const input = await body(c.req.raw, readingInput);
  const result = await setReading(callerOf(c), c.req.param("id"), input);
  // Finished (or not after all): marked so on the person's own book servers too (lib/reading-servers.ts).
  if (input.status === "finished" || input.status === "none") await markOnServers({ ...callerOf(c), files: c.var.files }, c.req.param("id"), input.status === "finished").catch(() => {});
  return c.json(result);
});
inventory.patch("/items/:id/reads/:readId", requireOwnWriter, async (c) =>
  c.json(await editRead(callerOf(c), c.req.param("id"), c.req.param("readId"), await body(c.req.raw, readPatch))),
);
inventory.delete("/items/:id/reads/:readId", requireOwnWriter, async (c) => c.json(await deleteRead(callerOf(c), c.req.param("id"), c.req.param("readId"))));
// The thing's copies on the household's reading servers (lib/reading-servers.ts), and titles that might be it.
inventory.get("/items/:id/reading-sources", async (c) => c.json(await itemReadingSources(callerOf(c), c.req.param("id"))));
inventory.post("/items/:id/reading-sources/:sourceId", requireWriter, async (c) => c.json(await linkSource(callerOf(c), c.req.param("sourceId"), c.req.param("id"))));
inventory.delete("/items/:id/reading-sources/:sourceId", requireWriter, async (c) => c.json(await refuseSource(callerOf(c), c.req.param("sourceId"), c.req.param("id"))));
// ── Recently viewed (lib/recently-viewed.ts): each person's own, for the dashboard ──────────────────────────
/** A thing's page opened: viewers too (it changes nothing of the household's). */
inventory.post("/items/:id/viewed", async (c) => {
  await recordView(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});
inventory.get("/recently-viewed", async (c) => {
  const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(12).default(6) }).parse(c.req.query());
  return c.json({ data: await recentlyViewed(callerOf(c), limit) });
});
/** Each person's dashboard: sections hidden and their order (lib/dashboard-layout.ts). Viewers too — it's their own. */
inventory.get("/dashboard-layout", async (c) => c.json(await getDashboardLayout(callerOf(c))));
inventory.put("/dashboard-layout", async (c) => c.json(await setDashboardLayout(callerOf(c), (await body(c.req.raw, z.object({ layout: dashboardLayout.nullable() }))).layout)));
/** Each person's Getting started (lib/setup.ts): the goals they chose, hidden or not, and what its steps count. */
inventory.get("/setup", async (c) => c.json(await getSetup(callerOf(c))));
inventory.put("/setup", async (c) => c.json(await setSetup(callerOf(c), await body(c.req.raw, setupInput))));
// ── Repairs and cost of ownership (lib/repairs.ts) ──────────────────────────
inventory.get("/items/:id/repairs", async (c) => c.json({ data: await repairs.listRepairs(callerOf(c), c.req.param("id")) }));
inventory.post("/items/:id/repairs", requireWriter, async (c) => c.json(await repairs.createRepair(callerOf(c), c.req.param("id"), await body(c.req.raw, repairInput)), 201));
inventory.patch("/repairs/:id", requireWriter, async (c) => c.json(await repairs.updateRepair(callerOf(c), c.req.param("id"), await body(c.req.raw, repairPatch))));
inventory.delete("/repairs/:id", requireWriter, async (c) => {
  await repairs.deleteRepair(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});
inventory.get("/items/:id/cost", async (c) => c.json(await repairs.ownershipCost(callerOf(c), c.req.param("id"))));

/** The replacement forecast: things by the year they're likely due (estimates from lifespans — lib/lifespans.ts). */
inventory.get("/replacements", async (c) => {
  const { years } = z.object({ years: z.coerce.number().int().min(1).max(30).default(10) }).parse(c.req.query());
  return c.json(await replacementForecast(callerOf(c), { years }));
});
inventory.get("/room-reviews", async (c) => c.json({ data: await roomsToReview(callerOf(c)) }));
inventory.get("/room-reviews/:locationId", async (c) => c.json(await getRoomReview(callerOf(c), c.req.param("locationId"))));
inventory.post("/room-reviews/:locationId", requireWriter, async (c) => c.json(await startRoomReview(callerOf(c), c.req.param("locationId"))));
inventory.post("/room-reviews/:locationId/items/:itemId", requireWriter, async (c) => {
  const { outcome, locationId } = await body(c.req.raw, reviewItemBody);
  return c.json(await checkInReview(callerOf(c), c.req.param("locationId"), c.req.param("itemId"), outcome, locationId));
});
inventory.post("/room-reviews/:locationId/finish", requireWriter, async (c) => c.json(await finishRoomReview(callerOf(c), c.req.param("locationId"))));

// ── A thing's life, and dated notes on it (lib/life.ts) ─────────────────────
inventory.get("/items/:id/life", async (c) => c.json(await itemLife(callerOf(c), c.req.param("id"))));
inventory.post("/items/:id/notes", requireWriter, async (c) => c.json(await addItemNote(callerOf(c), c.req.param("id"), await body(c.req.raw, itemNoteInput)), 201));
inventory.patch("/item-notes/:id", requireWriter, async (c) => c.json(await updateItemNote(callerOf(c), c.req.param("id"), await body(c.req.raw, itemNotePatch))));
inventory.delete("/item-notes/:id", requireWriter, async (c) => {
  await deleteItemNote(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});

inventory.get("/items/:id/history", async (c) => {
  const page = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), offset: z.coerce.number().int().min(0).default(0) }).parse(c.req.query());
  return c.json(await itemHistory(callerOf(c), c.req.param("id"), page));
});

/** How-to videos on the thing itself (YouTube): add one from a link, or remove one (`videoId` is the video's own id). */
inventory.post("/items/:id/videos", requireWriter, async (c) =>
  c.json(await addItemVideo(callerOf(c), c.req.param("id"), (await body(c.req.raw, taskVideoInput)).url), 201),
);
inventory.delete("/items/:id/videos/:videoId", requireWriter, async (c) => c.json(await removeItemVideo(callerOf(c), c.req.param("id"), c.req.param("videoId"))));

inventory.get("/items/:id", async (c) => c.json(await itemDetail(callerOf(c), c.req.param("id"))));

/** Everything about it, written out for its printable sheet (?parts=photos,notes,… — default all; lib/item-sheet.ts). */
inventory.get("/items/:id/sheet", async (c) => c.json(await itemSheet(callerOf(c), c.req.param("id"), sheetPartsFrom(c.req.query("parts")), c.var.config.PUBLIC_URL)));

/** The sheet as a PDF the server draws, signed with the household's key (lib/item-pdf.ts); ?parts= as for the sheet. */
inventory.get("/items/:id/sheet.pdf", async (c) => {
  const { filename, bytes } = await itemPdf(callerOf(c), c.var.files, c.req.param("id"), sheetPartsFrom(c.req.query("parts")), c.var.config.PUBLIC_URL);
  return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${filename.replace(/[^\x20-\x7e]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    "Cache-Control": "no-store",
  });
});

/**
 * The same as Markdown with its photos and documents, signed with the household's key (lib/item-sheet.ts) — a ZIP,
 * streamed. API keys too, read-only ones included (the ferret CLI exports with one): it holds nothing a key can't
 * already read, one thing at a time. Download everything (the whole household) stays a real sign-in.
 */
inventory.get("/items/:id/export.zip", async (c) => {
  const { filename, stream } = await itemExport(callerOf(c), c.var.files, c.req.param("id"), sheetPartsFrom(c.req.query("parts")), c.var.config.PUBLIC_URL);
  return c.body(stream, 200, {
    "Content-Type": "application/zip",
    "Content-Disposition": `attachment; filename="${filename.replace(/[^\x20-\x7e]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    "Cache-Control": "no-store",
  });
});

/** One change to many things: move, category, tag, untag, delete (≤200 at a time). */
inventory.post("/items/bulk", requireWriter, async (c) => c.json(await svc.bulkItems(callerOf(c), await body(c.req.raw, itemsBulk))));

inventory.post("/items", requireWriter, async (c) => {
  const input = await body(c.req.raw, itemInput);
  return c.json(await svc.createItem(callerOf(c), input), 201);
});

inventory.patch("/items/:id", requireWriter, async (c) => {
  const input = await body(c.req.raw, itemPatch);
  return c.json(await svc.updateItem(callerOf(c), c.req.param("id"), input));
});

inventory.delete("/items/:id", requireWriter, async (c) => {
  await svc.deleteItem(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});

// ── Warranties ──────────────────────────────────────────────────────────────
/** Every warranty in the household, soonest to end first. ?status=active|expiring|expired narrows it. */
inventory.get("/warranties", async (c) => {
  const status = z.enum(["active", "expiring", "expired"]).optional().parse(c.req.query("status") || undefined);
  return c.json({ data: await svc.listWarranties(callerOf(c), status) });
});

inventory.get("/items/:id/warranties", async (c) => c.json({ data: await warranties.itemWarranties(callerOf(c), c.req.param("id")) }));

inventory.post("/items/:id/warranties", requireWriter, async (c) =>
  c.json(await warranties.createWarranty(callerOf(c), c.req.param("id"), await body(c.req.raw, warrantyInput)), 201),
);

inventory.patch("/warranties/:id", requireWriter, async (c) =>
  c.json(await warranties.updateWarranty(callerOf(c), c.req.param("id"), await body(c.req.raw, warrantyPatch))),
);

inventory.delete("/warranties/:id", requireWriter, async (c) => {
  await warranties.deleteWarranty(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});

// ── Attachments (photos & documents, stored encrypted per household) ────────
const uploadLimit = createMiddleware<AppEnv>((c, next) =>
  bodyLimit({
    maxSize: c.var.config.MAX_UPLOAD_MB * 1024 * 1024,
    onError: (c) =>
      c.json({ error: { code: "http_413", message: `Files can be up to ${c.var.config.MAX_UPLOAD_MB} MB` } }, 413),
  })(c, next),
);

inventory.get("/items/:id/attachments", async (c) => {
  const rows = await c.var.db
    .select(attachmentFields)
    .from(attachment)
    .where(
      and(
        eq(attachment.itemId, c.req.param("id")),
        eq(attachment.householdId, c.var.householdId),
        isNull(attachment.deletedAt),
      ),
    )
    .orderBy(...PHOTO_ORDER);
  return c.json({ data: rows });
});

/**
 * multipart/form-data: `file` (required), `kind` = photo | document (default photo); optionally the browser's own
 * `thumbnail` and `preview` (the vision model's copy) of a photo, so the server needn't make them (lib/attachments.ts).
 */
inventory.post("/items/:id/attachments", requireWriter, uploadLimit, async (c) => {
  const form = await c.req.parseBody().catch(() => {
    throw new HTTPException(400, { message: "Body must be multipart/form-data" });
  });
  const file = form.file;
  if (!(file instanceof File)) throw new HTTPException(400, { message: 'Send the upload in a "file" field' });
  const kind = z.enum(attachmentKinds).default("photo").safeParse(form.kind ?? undefined);
  if (!kind.success) throw new HTTPException(422, { message: "kind must be photo or document" });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const copy = async (part: unknown) => (part instanceof File ? new Uint8Array(await part.arrayBuffer()) : undefined);
  const made = { thumbnail: await copy(form.thumbnail), preview: await copy(form.preview) };
  // repairId: a repair's before/after photo or invoice (the repair must be this item's) — not read for suggestions.
  const repairId = typeof form.repairId === "string" && form.repairId ? await repairs.repairOfItem(callerOf(c), c.req.param("id"), form.repairId) : null;
  // analyze=false: nothing to read in it (a room scan's crop of something already named) — no AI action spent.
  const analyze = form.analyze !== "false" && !repairId;
  // croppedFrom: a crop of one of its photos — it takes that photo's reading along (lib/attachments.ts).
  const croppedFrom = typeof form.croppedFrom === "string" && form.croppedFrom && !repairId ? form.croppedFrom : undefined;
  const row = await addAttachment(callerOf(c), c.var.files, c.req.param("id"), { bytes, filename: file.name, kind: kind.data, made, analyze, repairId, croppedFrom });
  // main=true: it's the item's picture from now on (a crop of one of its photos).
  if (form.main === "true" && kind.data === "photo") await setMainPhoto(callerOf(c), row.id);
  return c.json(row, 201);
});

/** Files of properties, places and tasks matching `q` (a thing's are found with the thing: GET /items?q=). */
inventory.get("/attachments/search", async (c) => {
  const q = (c.req.query("q") ?? "").trim().slice(0, 200);
  return c.json({ data: q ? await searchFiles(callerOf(c), q) : [] });
});

/** A property's, a place's, a maintenance task's or a done record's photos and documents (`?propertyId=`…: one). */
inventory.get("/attachments", async (c) => {
  const of = fileOwnerQuery.safeParse(c.req.query());
  if (!of.success) throw new HTTPException(422, { message: of.error.issues[0]?.message ?? "Give one of propertyId, locationId, taskId or doneId" });
  return c.json({ data: await listFiles(callerOf(c), of.data) });
});

/**
 * A photo or document for a property, a place, a maintenance task or a done record (multipart: `file`, `kind`, and one
 * of `propertyId`, `locationId`, `taskId`, `doneId`). Not read by the AI; a thing's task or done record keeps it with
 * the thing.
 */
inventory.post("/attachments", requireWriter, uploadLimit, async (c) => {
  const form = await c.req.parseBody().catch(() => {
    throw new HTTPException(400, { message: "Body must be multipart/form-data" });
  });
  const file = form.file;
  if (!(file instanceof File)) throw new HTTPException(400, { message: 'Send the upload in a "file" field' });
  const kind = z.enum(attachmentKinds).default("photo").safeParse(form.kind ?? undefined);
  if (!kind.success) throw new HTTPException(422, { message: "kind must be photo or document" });
  const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const of = fileOwnerQuery.safeParse({ propertyId: text(form.propertyId), locationId: text(form.locationId), taskId: text(form.taskId), doneId: text(form.doneId) });
  if (!of.success) throw new HTTPException(422, { message: of.error.issues[0]?.message ?? "Give one of propertyId, locationId, taskId or doneId" });
  const o = of.data;
  const to = o.propertyId ? { propertyId: o.propertyId } : o.locationId ? { locationId: o.locationId } : o.taskId ? { taskId: o.taskId } : { doneId: o.doneId! };
  const copy = async (part: unknown) => (part instanceof File ? new Uint8Array(await part.arrayBuffer()) : undefined);
  const row = await addAttachment(callerOf(c), c.var.files, to, {
    bytes: new Uint8Array(await file.arrayBuffer()),
    filename: file.name,
    kind: kind.data,
    made: { thumbnail: await copy(form.thumbnail) },
  });
  return c.json(row, 201);
});

/** Makes a photo its item's main photo: its picture in lists, first on its page. */
inventory.post("/attachments/:id/main", requireWriter, async (c) => c.json(await setMainPhoto(callerOf(c), c.req.param("id"))));

inventory.get("/attachments/:id/content", (c) => serveAttachment(c, "original"));
/** The small WebP for grids; falls back to the original when no thumbnail could be made. */
inventory.get("/attachments/:id/thumbnail", (c) => serveAttachment(c, "thumbnail"));

async function serveAttachment(c: Context<AppEnv>, variant: "original" | "thumbnail") {
  const [row] = await c.var.db
    .select()
    .from(attachment)
    .where(
      and(eq(attachment.id, c.req.param("id")!), eq(attachment.householdId, c.var.householdId), isNull(attachment.deletedAt)),
    );
  if (!row) throw new HTTPException(404, { message: "Attachment not found" });
  // An original removed to free space is answered with its small copy.
  const thumbnail = (variant === "thumbnail" || row.originalRemovedAt) && row.thumbnailKey;
  const bytes = await c.var.files.get(row.householdId, thumbnail ? row.thumbnailKey! : row.blobKey);
  if (!bytes) throw new HTTPException(404, { message: "Attachment file is missing" });
  return c.body(bytes, 200, {
    // A thumbnail is WebP when the server made it; one a browser made may be JPEG (Safari can't write WebP).
    "Content-Type": thumbnail ? (sniffContentType(bytes) ?? "image/webp") : row.contentType,
    ...(row.originalRemovedAt && variant === "original" && { "X-Ferret-Small-Copy": "1" }),
    "Content-Length": String(bytes.length),
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(row.filename)}`,
    // Attachments never change once uploaded, so browsers can keep them a while.
    "Cache-Control": "private, max-age=86400",
  });
}

/** Analyses an attachment again (after a failure, or to have it read afresh). */
inventory.post("/attachments/:id/analyze", requireWriter, async (c) => c.json(await analyzeAgain(callerOf(c), c.req.param("id")), 202));

/** Hide a file's suggestions (POST), or bring them back (DELETE: "Show the suggestions from your files"). */
inventory.on(["POST", "DELETE"], "/attachments/:id/dismiss-suggestions", requireWriter, async (c) => {
  const [row] = await c.var.db
    .update(attachment)
    .set({ suggestionsDismissedAt: c.req.method === "DELETE" ? null : new Date() })
    .where(
      and(eq(attachment.id, c.req.param("id")), eq(attachment.householdId, c.var.householdId), isNull(attachment.deletedAt)),
    )
    .returning({ id: attachment.id });
  if (!row) throw new HTTPException(404, { message: "Attachment not found" });
  return c.body(null, 204);
});

inventory.delete("/attachments/:id", requireWriter, async (c) => {
  await removeFile(callerOf(c), c.req.param("id"));
  return c.body(null, 204);
});
