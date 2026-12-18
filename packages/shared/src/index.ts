/**
 * Shared contracts used by the server (REST + MCP) and the web app.
 * One definition of "what an item is" for every client.
 */
import { z } from "zod";
import {
  type AiFillKind,
  aiFillKinds,
  categoryFieldTypes,
  isAmazonSite,
  isCurrency,
  isTimeZone,
  type ClaimStatus,
  claimStatuses,
  type SightingHow,
  type SightingKind,
  itemConditions,
  propertyTypes,
  intervalUnits,
  type MaintenanceStatus,
  type MissingDetail,
  missingDetails,
  NOTIFICATION_SERVICES,
  PROMPT_EXTRA_MAX,
  type UsageUnit,
  usageUnits,
  type WarrantyStatus,
  DASHBOARD_SECTIONS,
  DASHBOARD_SIDES,
  SETUP_GOALS,
  type SetupGoal,
} from "./utils";

export * from "./utils";


const optionalText = (max: number) => z.string().trim().max(max).optional().nullable();
/** Money is stored as integer cents to avoid float rounding. */
const cents = z.number().int().nonnegative().optional().nullable();

// ── Properties (a home, cabin, storage unit…) ───────────────────────────────
const propertyFields = z.object({
  name: z.string().trim().min(1).max(120).describe('What the household calls it: "Home", "Lake cabin", "Storage unit 12"'),
  type: z.enum(propertyTypes).describe("What kind of property it is"),
  street: optionalText(200).describe("Street address (used for its map picture, if maps are on)"),
  city: optionalText(120).describe("Town or city"),
  region: optionalText(120).describe("State, province or region"),
  postalCode: optionalText(20).describe("ZIP or postal code"),
  country: optionalText(80).describe("Country name"),
  yearBuilt: z.number().int().min(1600).max(2200).optional().nullable().describe("The year the building was built"),
  valueCents: cents.describe("What the property itself is worth, in cents (not its contents)"),
  notes: optionalText(5000).describe("Anything else worth keeping about it"),
});
export const propertyInput = propertyFields.extend({ type: propertyFields.shape.type.default("home") });
export type PropertyInput = z.infer<typeof propertyInput>;
/** Only the fields sent change (no defaults, or a rename would reset the type). */
export const propertyPatch = propertyFields.partial();
export type PropertyPatch = z.infer<typeof propertyPatch>;

// ── Locations (rooms, closets, shelves — nested via parentId) ───────────────
export const locationInput = z.object({
  propertyId: z.string().min(1).describe("The property it's in, from list_locations"),
  parentId: z.string().min(1).optional().nullable().describe("The location it's inside (a shelf in a closet), from list_locations; null: directly in the property"),
  name: z.string().trim().min(1).max(120).describe('What the household calls it: "Garage", "Hall closet", "Top shelf"'),
  icon: optionalText(64).describe("An icon name for the app (optional)"),
  notes: optionalText(5000).describe("Anything else worth keeping about it"),
});
export type LocationInput = z.infer<typeof locationInput>;
/** Rename or move a location within its property. */
export const locationPatch = locationInput.omit({ propertyId: true }).partial();
export type LocationPatch = z.infer<typeof locationPatch>;

// ── Categories and tags ─────────────────────────────────────────────────────
/** An extra field a category's items fill in, e.g. a TV's "Screen size" (number, "in"). */
export const categoryField = z.object({
  key: z.string().regex(/^[a-z0-9_]{1,40}$/),
  label: z.string().trim().min(1).max(60),
  type: z.enum(categoryFieldTypes),
  /** For "choice": the options. */
  options: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  /** Shown after a number, e.g. "in". */
  unit: z.string().trim().max(12).optional(),
});
export type CategoryField = z.infer<typeof categoryField>;
export type CustomFieldValues = Record<string, string | number>;

// ── Collections: coins, dolls, cards — kept as a set, with a want list ──────────────────────────────────
export const collectionInput = z.object({
  name: z.string().trim().min(1).max(80).describe('The collection\'s name: "US quarters", "Vinyl records"'),
  description: optionalText(2000).describe("What it is, what's being looked for"),
  /** Its kind of thing: the template whose fields are its columns (and new things in it start from). */
  templateId: z.string().min(1).nullable().optional().describe("The kind of thing in it, from list_templates: its fields are the collection's columns"),
});
export type CollectionInput = z.infer<typeof collectionInput>;
export const collectionPatch = collectionInput.partial();
export type CollectionPatch = z.infer<typeof collectionPatch>;

export interface CollectionSummary {
  id: string;
  name: string;
  description: string | null;
  templateId: string | null;
  /** Things owned (and how many pieces, counting quantities: duplicates). */
  owned: number;
  pieces: number;
  /** On the want list. */
  wanted: number;
  /** What the owned ones are worth (value, else price paid, × quantity), and cost. */
  valueCents: number;
  costCents: number;
  /** A photo to show it by (its most valuable thing's). */
  photoId: string | null;
  /** Of its things (owned or wanted), how many are trading cards, and coins or records — for Scan cards / Update values. */
  cards: number;
  coins: number;
}

// ── Item templates: a kind of thing with its own fields (coins, trading cards, dolls…) ───────────────────────
const templateFields = z.object({
  name: z.string().trim().min(1).max(80),
  icon: optionalText(64),
  fields: z.array(categoryField).max(30),
  /** What things made from it start in, and with. */
  categoryId: z.string().min(1).nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(10),
});
export const templateInput = templateFields.partial({ icon: true, categoryId: true, tags: true });
export type TemplateInput = z.infer<typeof templateInput>;
export const templatePatch = templateFields.partial();
export type TemplatePatch = z.infer<typeof templatePatch>;

export interface ItemTemplate {
  id: string;
  name: string;
  icon: string | null;
  fields: CategoryField[];
  categoryId: string | null;
  tags: string[];
  /** How many things are made from it. */
  itemCount: number;
}

const categoryFields = z.object({
  name: z.string().trim().min(1).max(80).describe('The category\'s name: "Power tools", "Kitchen appliances"'),
  parentId: z.string().min(1).nullable().describe("The category it's inside, from list_categories; null or left out: top level"),
  icon: optionalText(64).describe("An icon name for the app (optional)"),
  fields: z.array(categoryField).max(20).describe('Extra fields its items fill in, e.g. a TV\'s screen size: { key: "screen_size", label: "Screen size", type: "number", unit: "in" }'),
  lifespanYears: z.number().int().min(1).max(100).optional().nullable().describe("How many years its things usually last (overrides the typical lifespans Ferret knows), for the replacement forecast"),
});
export const categoryInput = categoryFields.partial({ parentId: true, icon: true, fields: true });
export type CategoryInput = z.infer<typeof categoryInput>;
export const categoryPatch = categoryFields.partial();
export type CategoryPatch = z.infer<typeof categoryPatch>;

export interface CategoryNode {
  id: string;
  name: string;
  icon: string | null;
  /** "Electronics › TV" */
  path: string;
  /** Its own fields; an item also gets its ancestors' (see `inheritedFields`). */
  fields: CategoryField[];
  /** How long its things usually last, if the household set it (else the typical lifespans apply). */
  lifespanYears: number | null;
  /** Items in this category itself (not counting subcategories). */
  itemCount: number;
  /** A photo of something in it (or in a subcategory), for its tile. */
  photoId: string | null;
  children: CategoryNode[];
}

export interface TagSummary {
  id: string;
  name: string;
  items: number;
  /** Used as a kit (Pack, Unpack, Check the kit). */
  kit: boolean;
}

/** PATCH /tags/:id: rename it (onto an existing tag = merge), or use it as a kit. */
export const tagPatch = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  kit: z.boolean().optional(),
});
export type TagPatch = z.infer<typeof tagPatch>;

const tagName = z.string().trim().min(1).max(40);

// ── Items ───────────────────────────────────────────────────────────────────
/**
 * A web link on an item — the maker's product page, the manual online, the support site, a printer's admin page.
 * http(s) only (no javascript: or data:); any host, LAN ones included. Ferret never fetches it.
 */
export const itemLink = z.object({
  url: z.url({ protocol: /^https?$/, error: "Use a web address starting with https:// (or http://)" }).max(2000),
  label: optionalText(80),
  /** Their own listing of it on a marketplace (eBay, Facebook Marketplace…): they're selling it. */
  selling: z.boolean().optional().describe("True when this is your own listing of it on a marketplace — you're selling it"),
});
export type ItemLink = z.infer<typeof itemLink>;

/** What happened to something you no longer have. */
/** "returned": something borrowed, given back to its owner (lib/loans.ts) — never chosen by hand. */
export const itemDispositions = ["sold", "given", "donated", "discarded", "lost", "stolen", "returned"] as const;
export type ItemDisposition = (typeof itemDispositions)[number];

/** Where a thing came from. The first five are the app's own ways to add one (it says which); the rest are set by the server. */
export const itemOrigins = ["app", "photos", "walkthrough", "roomscan", "scan", "cards", "collector", "label", "receipt", "words", "shared", "spreadsheet", "homeassistant", "paperless", "ferret", "claude", "api"] as const;
export type ItemOrigin = (typeof itemOrigins)[number];
export const appOrigins = ["app", "photos", "walkthrough", "scan", "cards", "collector", "label", "receipt", "words", "shared"] as const;

// ── Trading cards (Pokémon: TCGdex; Magic: Scryfall) ──────────────────────
export const cardGames = ["pokemon", "magic"] as const;
export type CardGame = (typeof cardGames)[number];
/** Which card a thing is (its id in the game's catalog) and the finish owned — what its price is looked up by. */
export const itemCard = z.object({
  game: z.enum(cardGames),
  id: z.string().trim().min(1).max(80),
  finish: z.string().trim().max(40).optional().nullable(),
});
export type ItemCard = z.infer<typeof itemCard>;

// ── Collector catalogs (LEGO: Rebrickable; coins: Numista; comics: Comic Vine; films and TV: TMDB; games: IGDB; records: Discogs; books by title: Open Library) ──
export const collectibleKinds = ["lego", "coin", "comic", "video", "game", "record", "book"] as const;
export type CollectibleKind = (typeof collectibleKinds)[number];
/** Numista's grades, worst to best: good, very good, fine, very fine, extremely fine, about uncirculated, uncirculated. */
export const coinGrades = ["g", "vg", "f", "vf", "xf", "au", "unc"] as const;
export type CoinGrade = (typeof coinGrades)[number];
/**
 * Which LEGO set, coin, comic, film or show a thing is (its id in the catalog) — for a coin also the issue (year and
 * mint) and grade, which its price is looked up by; for a film or show the format owned, and a show's season.
 */
export const itemCollectible = z.object({
  kind: z.enum(collectibleKinds),
  id: z.string().trim().min(1).max(80),
  issue: z.string().trim().max(40).optional().nullable(),
  grade: z.enum(coinGrades).optional().nullable(),
  /** A film or show: "DVD", "Blu-ray", "4K Ultra HD"…; a video game: the platform owned ("Nintendo Switch"). */
  format: z.string().trim().max(40).optional().nullable(),
  /** A show: which season (0 for its specials); none for the whole series. */
  season: z.number().int().min(0).max(200).optional().nullable(),
  /** A record: its condition, in Discogs' words ("Very Good Plus (VG+)"), which prices it. */
  condition: z.string().trim().max(40).optional().nullable(),
});
export type ItemCollectible = z.infer<typeof itemCollectible>;

// ── Graded coins and cards (PCGS, PSA): by the certificate number on the slab ──
export const gradingServices = ["pcgs", "psa"] as const;
export type GradingService = (typeof gradingServices)[number];
export const itemGraded = z.object({
  by: z.enum(gradingServices),
  cert: z.string().trim().regex(/^[0-9A-Za-z-]{4,30}$/),
});
export type ItemGraded = z.infer<typeof itemGraded>;

const itemFields = z.object({
  name: z.string().trim().min(1).max(200).describe('What it is, the way people would look for it: "Cordless drill"'),
  description: optionalText(5000).describe("A longer description: colour, size, what it's for"),
  brand: optionalText(120).describe("Who made it"),
  model: optionalText(120).describe("Model name or number, as on its label"),
  serialNumber: optionalText(120).describe("Its serial number, for warranty claims and insurance"),
  barcode: optionalText(64).describe("Its UPC/EAN barcode (also learned into the household's barcode book)"),
  quantity: z.number().int().min(0).describe("How many there are; to count stock up or down, adjust_stock logs the change"),
  minQuantity: z.number().int().min(0).max(100000).optional().nullable().describe("Keep at least this many: at or below it, it goes on the shopping list"),
  usageUnit: z.enum(usageUnits).optional().nullable().describe("What its counter measures, for maintenance by use (a car's miles, a mower's hours)"),
  condition: z.enum(itemConditions).optional().nullable().describe("What shape it's in"),
  purchaseDate: z.iso.date().optional().nullable().describe("When it was bought, yyyy-mm-dd"),
  installedOn: z.iso.date().optional().nullable().describe("When it was installed or first put to use, yyyy-mm-dd (a water heater, a furnace, an appliance that came with the house): its expected life counts from here"),
  returnBy: z.iso.date().optional().nullable().describe("The last day the store takes it back, yyyy-mm-dd — what_needs_attention says so the week before"),
  purchasePriceCents: cents.describe("What was paid for one, in cents (12999 = $129.99)"),
  valueCents: cents.describe("What one is worth now, in cents — used for the insurance report"),
  notes: optionalText(10000).describe("Anything else worth keeping: where the spare key is, quirks, settings"),
  favorite: z.boolean().describe("Starred, to find quickly in the app"),
  heir: optionalText(120).describe("Who should have it one day"),
  isContainer: z.boolean().describe("A box, bin or case that holds other items (they set containerItemId to it)"),
  locationId: z.string().min(1).optional().nullable().describe("Where it's kept: a location id from list_locations (null: nowhere in particular)"),
  containerItemId: z.string().min(1).optional().nullable().describe("The box it's in: an item id with isContainer; it's then wherever the box is"),
  partOfItemId: z
    .string()
    .min(1)
    .optional()
    .nullable()
    .describe("The thing this is a part or supply for (an item id): bags for a dust collector, filters for a furnace — listed on that thing's page under Parts & supplies. Put the part number in model"),
  categoryId: z.string().min(1).optional().nullable().describe("A category id from list_categories"),
  tags: z.array(tagName).max(30).describe("Tag names; new ones are created. When updating, the full new list"),
  customFields: z
    .record(z.string(), z.union([z.string().max(500), z.number()]))
    .optional()
    .nullable()
    .describe("Values for its category's or template's extra fields, by their keys (list_categories shows them)"),
  templateId: z.string().min(1).optional().nullable().describe("The item template it's made from (list_categories), whose fields it then has"),
  collectionId: z.string().min(1).optional().nullable().describe("The collection it's part of (list_collections)"),
  collectionNumber: z.number().min(-100000).max(1000000).optional().nullable().describe("Its place in its collection's order: a series' volume (3), an issue, a year (decimals sort between: 1.5)"),
  collectionLabel: optionalText(40).describe('How its place reads when a number alone doesn\'t say it: "Annual 2", "Vol. 3"'),
  wanted: z.boolean().describe("On the want list: not owned yet — left out of totals, the report, stock and search unless asked for"),
  links: z.array(itemLink).max(10).optional().nullable().describe("Web links: the maker's page, the manual online… When updating, the full new list"),
  disposition: z
    .enum(itemDispositions)
    .optional()
    .nullable()
    .describe("No longer had: sold, given (away), donated (to a charity), discarded, lost or stolen (null: still have it). Gone items leave lists and totals"),
  disposedOn: z.iso.date().optional().nullable().describe("When it went, yyyy-mm-dd"),
  disposalCents: cents.describe("What it sold for, what insurance paid, or (donated) what it was worth when given, in cents"),
  disposedTo: optionalText(200).describe("Who it went to: the charity or organisation for a donation"),
  disposalNote: optionalText(2000).describe("Who it went to, or what happened (for a lost or stolen claim)"),
  replacementCents: cents.describe("What it would cost to replace today, in cents (for the insurance report)"),
  lifespanYears: z.number().int().min(1).max(100).optional().nullable().describe("How many years this one should last, if not its category's or the typical lifespan — for the replacement forecast"),
  replacedById: z.string().min(1).optional().nullable().describe("What replaced it, once it's gone: the new item's id — both pages link the other"),
  card: itemCard.optional().nullable().describe("A trading card: which one in its game's catalog (Pokémon: TCGdex id like sv01-025; Magic: Scryfall id) and the finish owned"),
  graded: itemGraded.optional().nullable().describe("A graded coin or card: who graded it (pcgs or psa) and the certificate number on its slab"),
  collectible: itemCollectible
    .optional()
    .nullable()
    .describe("A LEGO set (Rebrickable set number like 75192-1), coin (Numista type id, with its issue id and grade), comic (Comic Vine issue id) film or show (TMDB, movie-603 or tv-1396, with the format and a show's season) video game (IGDB id, with the platform as format) record (Discogs release id, with its condition) or book (Open Library work id, e.g. OL27482W) — which one in its collector catalog"),
});
export const itemInput = itemFields.extend({
  origin: z.enum(appOrigins).optional().describe("Which of the app's ways added it; ignored for Claude and API keys (recorded by the server)"),
  quantity: itemFields.shape.quantity.default(1),
  favorite: itemFields.shape.favorite.default(false),
  isContainer: itemFields.shape.isContainer.default(false),
  tags: itemFields.shape.tags.default([]),
  wanted: itemFields.shape.wanted.default(false),
  copyFilesFrom: z
    .object({
      itemId: z.string().min(1),
      kinds: z.array(z.enum(["photo", "document"])).max(2).default(["photo", "document"]),
    })
    .optional()
    .describe("Another like this one: bring that item's photos and/or documents along — the same stored files, not copies (one manual on several things is stored once)"),
});
export type ItemInput = z.infer<typeof itemInput>;
/** Only the fields sent change (no defaults here, or a rename would reset the quantity). */
export const itemPatch = itemFields.partial();
export type ItemPatch = z.infer<typeof itemPatch>;

/** The orders a list can come in: last changed (the default), name, value, when bought, when added… and a collection's order. */
export const itemSorts = ["updated", "name", "value", "bought", "added", "scanned", "seen", "number"] as const;
export type ItemSort = (typeof itemSorts)[number];

export const listQuery = z.object({
  q: z.string().trim().max(200).optional(),
  /** Exact barcode lookup (what a scanner returns, e.g. an EAN-13). */
  barcode: z.string().trim().min(1).max(64).optional(),
  locationId: z.string().optional(),
  missing: z.enum(missingDetails).optional(),
  /** This category and its subcategories. */
  categoryId: z.string().optional(),
  /** Items with this tag (by name, any case). */
  tag: z.string().trim().max(40).optional(),
  /** What's directly inside this box. */
  containerItemId: z.string().optional(),
  /** "true": leave out things inside boxes (a room shows its boxes, not every box's contents). */
  topLevel: z.enum(["true", "false"]).optional(),
  /** "true": only boxes (for "put it in a box"). */
  boxes: z.enum(["true", "false"]).optional(),
  /** "only": things you no longer have (sold, given away, lost…) — otherwise they're left out. */
  gone: z.enum(["only"]).optional(),
  /** What's in this collection. */
  collectionId: z.string().optional(),
  /** The want list: "include" it with what's owned, or "only" it — otherwise wanted things are left out. */
  wanted: z.enum(["include", "only"]).optional(),
  /** Things added this way (app, photos, walkthrough, scan, label, spreadsheet, homeassistant, claude, api). */
  origin: z.enum(itemOrigins).optional(),
  /** Not scanned since this day (yyyy-mm-dd) — never scanned counts: "what hasn't been seen in a year?" */
  notScannedSince: z.iso.date().optional(),
  /** Not seen since this day (yyyy-mm-dd): no scan, "Still here" or room review since, and added before it. */
  notSeenSince: z.iso.date().optional(),
  /** "only": things nobody can find (marked "Can't find it", not yet found or given up as lost). */
  misplaced: z.enum(["only"]).optional(),
  /** Worth (value, else price paid) at least / at most this many cents. */
  minWorth: z.coerce.number().int().min(0).optional(),
  maxWorth: z.coerce.number().int().min(0).optional(),
  /** Bought on or after / on or before this day (yyyy-mm-dd). */
  boughtFrom: z.iso.date().optional(),
  boughtTo: z.iso.date().optional(),
  /**
   * Lists (not searches): "category" folds every category with at least `FOLD_AT` matching things into one row
   * (`folded`, listed before the things on the first pages) — never the category being filtered by.
   */
  fold: z.enum(["category"]).optional(),
  /** Lists (not searches): the order — last changed (default), name, value, when bought, when added, last scanned, last seen. */
  sort: z.enum(itemSorts).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  /** Searches: "later" answers at once with the sure matches (and `checking`); "now" (default) checks the maybe-matches first. */
  judge: z.enum(["now", "later"]).optional(),
  /** Searches: "exclude" leaves out what documents say (manuals, receipts) — only the things themselves and their photos. */
  documents: z.enum(["include", "exclude"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListQuery = z.infer<typeof listQuery>;

// ── Warranties ──────────────────────────────────────────────────────────────
const warrantyFields = {
  provider: optionalText(120).describe('Who stands behind it: "Bosch", "Best Buy Geek Squad"'),
  startsOn: z.iso.date().optional().nullable().describe("When cover began, yyyy-mm-dd (usually the purchase date)"),
  endsOn: z.iso.date().describe("When cover ends, yyyy-mm-dd"),
  coverage: optionalText(2000).describe('What it covers: "parts and labour", "accidental damage"'),
  /** The document it came from (receipt, warranty card), if any. */
  attachmentId: z.string().min(1).optional().nullable().describe("The receipt or warranty card it came from: a document's id from get_item"),
  notes: optionalText(5000).describe("Anything else: how to claim, the registration number"),
};
export const warrantyInput = z
  .object(warrantyFields)
  .refine((w) => !w.startsOn || w.startsOn <= w.endsOn, { message: "A warranty can't end before it starts", path: ["endsOn"] });
export type WarrantyInput = z.infer<typeof warrantyInput>;
export const warrantyPatch = z.object({ ...warrantyFields, endsOn: warrantyFields.endsOn.optional() });
export type WarrantyPatch = z.infer<typeof warrantyPatch>;

export interface Warranty extends WarrantyInput {
  id: string;
  householdId: string;
  itemId: string;
  status: WarrantyStatus;
  createdAt: string;
}

// ── Repairs ─────────────────────────────────────────────────────────────────
const repairFields = {
  repairedOn: z.iso.date().describe("When it was repaired, yyyy-mm-dd"),
  work: z.string().trim().min(1).max(300).describe('What was done: "Replaced the drain pump"'),
  problem: optionalText(2000).describe('What went wrong: "Wouldn\'t drain, error E21"'),
  providerId: z.string().min(1).optional().nullable().describe("Who did it, if not you: a service provider's id (list_providers)"),
  parts: optionalText(1000).describe('Parts used: "Drain pump 00436440"'),
  costCents: z.number().int().min(0).max(1_000_000_000).optional().nullable().describe("What it cost, in cents (parts and labour)"),
  taskId: z.string().min(1).optional().nullable().describe("The maintenance task it was part of, if any (its id from list_maintenance)"),
};
export const repairInput = z.object({
  ...repairFields,
  /** A warranty on the repair itself: added as a warranty of the item (from the repair day to `endsOn`). */
  warrantyEndsOn: z.iso.date().optional().nullable().describe("If the repair has its own warranty: when it ends, yyyy-mm-dd — added to the item's warranties"),
});
export type RepairInput = z.infer<typeof repairInput>;
export const repairPatch = z.object(repairFields).partial();
export type RepairPatch = z.infer<typeof repairPatch>;

export interface Repair {
  id: string;
  itemId: string;
  repairedOn: string;
  work: string;
  problem: string | null;
  providerId: string | null;
  /** The provider's name, for showing. */
  providerName: string | null;
  parts: string | null;
  costCents: number | null;
  warrantyId: string | null;
  /** The repair warranty's end, while it exists. */
  warrantyEndsOn: string | null;
  taskId: string | null;
  taskTitle: string | null;
  /** Who logged it. */
  by: string | null;
  /** Photos and documents of it (attachments of the item with this repairId). */
  attachmentIds: string[];
  createdAt: string;
}

/** What owning a thing has cost (GET /items/:id/cost): paid, maintenance, repairs, less what it sold for. */
export interface OwnershipCost {
  /** What was paid (× quantity), if known. */
  paidCents: number | null;
  maintenanceCents: number;
  /** Done maintenance with a cost. */
  maintenanceTimes: number;
  repairCents: number;
  repairs: number;
  /** What it sold for (or insurance paid), once gone. */
  backCents: number | null;
  totalCents: number;
  /** Years owned so far (or until it went), at least one. */
  years: number;
  perYearCents: number;
  /** When owning it began: bought, or added. */
  since: string;
}

// ── Service providers ───────────────────────────────────────────────────────
const providerFields = z.object({
  name: z.string().trim().min(1).max(120).describe('The business or person: "Acme Heating & Air"'),
  trade: optionalText(60).describe('What they do: "Plumber", "HVAC", "Appliance repair"'),
  contactName: optionalText(120).describe("Who to ask for"),
  phone: optionalText(40).describe("Phone number, as they give it"),
  email: z.email().max(200).optional().nullable().or(z.literal("").transform(() => null)).describe("Email address"),
  website: optionalText(300).describe("Their website"),
  address: optionalText(300).describe("Their business address"),
  notes: optionalText(5000).describe("Anything worth remembering: rates, who to ask for, what they did well"),
});
export const providerInput = providerFields;
export type ProviderInput = z.infer<typeof providerInput>;
export const providerPatch = providerFields.partial();
export type ProviderPatch = z.infer<typeof providerPatch>;

export interface Provider extends ProviderInput {
  id: string;
  /** Maintenance tasks they usually do. */
  tasks: number;
  /** Times they did a job, the last one, and what was spent with them. */
  visits: number;
  lastVisit: string | null;
  spentCents: number;
}

/** A job a provider did: a maintenance log entry. */
export interface ProviderVisit {
  id: string;
  doneOn: string;
  taskId: string;
  taskTitle: string;
  itemId: string | null;
  itemName: string | null;
  note: string | null;
  costCents: number | null;
}

// ── Maintenance ─────────────────────────────────────────────────────────────
const interval = {
  intervalCount: z.number().int().min(1).max(1000).optional().nullable().describe('Repeats every this many intervalUnits ("every 3 months": 3); leave both out for a one-off'),
  intervalUnit: z.enum(intervalUnits).optional().nullable().describe("The unit of intervalCount"),
};
const bothOrNeither = (t: { intervalCount?: number | null; intervalUnit?: string | null }) =>
  t.intervalCount == null || t.intervalUnit != null;

export const maintenanceInput = z
  .object({
    title: z.string().trim().min(1).max(200).describe('What to do: "Replace furnace filter", "Clean gutters"'),
    notes: optionalText(5000).describe("How to do it: the part number, steps, what to watch for"),
    itemId: z.string().min(1).optional().nullable().describe("The item it's for (search_inventory); leave out for a place or the whole household"),
    locationId: z.string().min(1).optional().nullable().describe('The place it\'s for, e.g. "Clean gutters" on the roof (list_locations)'),
    ...interval,
    dueOn: z.iso.date().optional().describe("When it's next due, yyyy-mm-dd; defaults to one interval from today (today for a one-off)"),
    attachmentId: z.string().min(1).optional().nullable().describe("The manual it came from: a document's id from get_item"),
    providerId: z.string().min(1).optional().nullable().describe("Who usually does it, from list_providers"),
    partItemId: z.string().min(1).optional().nullable().describe("The consumable it uses (a filter item): marking it done takes partQuantity out of stock"),
    partQuantity: z.number().int().min(1).max(1000).optional().describe("How many of the part each time (default 1)"),
    usageEvery: z.number().int().min(1).max(10_000_000).optional().nullable().describe('Also (or only) due every this much use, in the item\'s usageUnit ("every 5,000 miles": 5000). Needs itemId'),
    suggestionId: z.string().min(1).optional().describe("The suggested maintenance it was added from (list_maintenance's suggestions), so it leaves that list"),
  })
  .refine(bothOrNeither, { message: "Say how often: a number and a unit", path: ["intervalUnit"] })
  .refine((t) => !t.usageEvery || t.itemId, { message: "Maintenance by use needs the thing it's on", path: ["usageEvery"] });
export type MaintenanceInput = z.infer<typeof maintenanceInput>;

export const maintenancePatch = z
  .object({
    title: z.string().trim().min(1).max(200).describe("What to do"),
    notes: optionalText(5000).describe("How to do it: the part number, steps, what to watch for"),
    itemId: z.string().min(1).nullable().describe("The item it's for (search_inventory); null: not on an item"),
    locationId: z.string().min(1).nullable().describe("The place it's for (list_locations); null: not on a place"),
    providerId: z.string().min(1).nullable().describe("Who usually does it, from list_providers; null: the household"),
    partItemId: z.string().min(1).nullable().describe("The consumable it uses (a filter item); null: none"),
    partQuantity: z.number().int().min(1).max(1000).describe("How many of the part each time"),
    ...interval,
    usageEvery: z.number().int().min(1).max(10_000_000).nullable().describe("Due every this much use, in the item's usageUnit; null: not by use"),
    /** Reschedule: when it's next due (also re-opens a finished one-off). */
    dueOn: z.iso.date().describe("Reschedule: when it's next due, yyyy-mm-dd (also re-opens a finished one-off)"),
  })
  .partial()
  .refine(bothOrNeither, { message: "Say how often: a number and a unit", path: ["intervalUnit"] });
export type MaintenancePatch = z.infer<typeof maintenancePatch>;

export const maintenanceDone = z.object({
  doneOn: z.iso.date().optional().describe("When it was done, yyyy-mm-dd; today if left out. The next due date counts from this day"),
  note: optionalText(2000).describe("Anything worth remembering about this time"),
  costCents: cents.describe("What it cost this time, in cents"),
  providerId: z.string().min(1).optional().nullable().describe("Who did it this time (list_providers); left out: the task's usual provider; null: the household"),
  usePart: z.boolean().optional().describe("Take the task's part out of stock (default true; false when an old one was cleaned instead)"),
  reading: z.number().min(0).max(1_000_000_000).optional().describe("Maintenance by use: what the item's counter says now; the next one is due usageEvery after it"),
});
export type MaintenanceDone = z.infer<typeof maintenanceDone>;

/** A how-to video on a maintenance task (YouTube; only its id is stored, with what YouTube said about it). */
export interface TaskVideo {
  id: string;
  videoId: string;
  title: string | null;
  channel: string | null;
  /** Its length, when known (only with a YouTube key). */
  seconds: number | null;
}
export const taskVideoInput = z.object({
  url: z.string().trim().min(1).max(500).describe("A YouTube link (or video id) showing how to do the task"),
});
export type TaskVideoInput = z.infer<typeof taskVideoInput>;
/** A video found by searching YouTube (only on servers with a YouTube key). */
export interface VideoHit {
  videoId: string;
  title: string;
  channel: string | null;
  seconds: number | null;
}

export interface MaintenanceTask {
  id: string;
  title: string;
  notes: string | null;
  itemId: string | null;
  itemName: string | null;
  locationId: string | null;
  /** Where: the item's place, or the task's own location. */
  place: string | null;
  intervalCount: number | null;
  intervalUnit: (typeof intervalUnits)[number] | null;
  dueOn: string | null;
  lastDoneOn: string | null;
  attachmentId: string | null;
  providerId: string | null;
  providerName: string | null;
  /**
   * The consumable it uses: how many each time (`uses`), how many are in stock (`left`), and `shortOn` — the first
   * time it's due (or expected to be) without enough left, counting the other tasks that use it, within a year.
   */
  part: { itemId: string; name: string; uses: number; left: number; shortOn: string | null } | null;
  status: MaintenanceStatus;
  /** Due by time alone (`dueOn` may be sooner: by use). */
  timeDueOn: string | null;
  /** Maintenance by use: every `usageEvery` of the item's `unit`, next at `dueAt`; `now` is its latest reading. */
  usage: { every: number; dueAt: number; unit: UsageUnit; now: number | null; perDay: number | null } | null;
  /** `dueOn` is an estimate from how fast the item's used (not a calendar date). */
  dueEstimated: boolean;
  /** How-to videos for it. */
  videos: TaskVideo[];
  /** How-to videos on its thing (none for a house-wide task), shown with its own. */
  thingVideos: TaskVideo[];
}

// ── Readings (maintenance by use) ───────────────────────────────────────────
export const usageReadingInput = z.object({
  value: z.number().min(0).max(1_000_000_000).describe("What the counter says now, in the item's usageUnit"),
  readOn: z.iso.date().optional().describe("When it was read, yyyy-mm-dd; today if left out"),
  note: optionalText(200).describe("Anything worth noting with the reading"),
});
export type UsageReadingInput = z.infer<typeof usageReadingInput>;

export interface UsageReading {
  id: string;
  value: number;
  readOn: string;
  note: string | null;
  by: string | null;
}

export interface UsageSummary {
  unit: UsageUnit | null;
  /** Newest first. */
  readings: UsageReading[];
  now: number | null;
  /** How fast it goes up, per day (from the last year's readings); null until there are two a week apart. */
  perDay: number | null;
}

export interface MaintenanceLogEntry {
  id: string;
  doneOn: string;
  doneByName: string | null;
  providerName: string | null;
  note: string | null;
  costCents: number | null;
}

// ── Warranty claims ─────────────────────────────────────────────────────────
/** Still waiting on the provider. */
export const openClaimStatuses: readonly ClaimStatus[] = ["filed", "in_progress", "approved"];

const claimFields = z.object({
  filedOn: z.iso.date().describe("When the claim was made, yyyy-mm-dd; today if left out"),
  problem: z.string().trim().min(1).max(2000).describe("What went wrong, in the person's words"),
  reference: optionalText(120).describe("The provider's claim or case number"),
  status: z.enum(claimStatuses).describe("Where it stands: filed, in_progress, approved, denied or resolved"),
  resolution: optionalText(2000).describe("How it ended: repaired, replaced, refunded…"),
  resolvedOn: z.iso.date().optional().nullable().describe("When it was closed, yyyy-mm-dd"),
  costCents: cents.describe("What the household paid out of pocket, in cents"),
  notes: optionalText(5000).describe("Anything else: calls made, who said what"),
});
export const claimInput = claimFields.partial({ filedOn: true, status: true });
export type ClaimInput = z.infer<typeof claimInput>;
export const claimPatch = claimFields.partial();
export type ClaimPatch = z.infer<typeof claimPatch>;

export interface WarrantyClaim {
  id: string;
  warrantyId: string;
  itemId: string;
  itemName: string;
  warrantyProvider: string | null;
  filedOn: string;
  problem: string;
  reference: string | null;
  status: ClaimStatus;
  resolution: string | null;
  resolvedOn: string | null;
  costCents: number | null;
  notes: string | null;
}

// ── Attachments (photos and documents on an item) ───────────────────────────
export const attachmentKinds = ["photo", "document"] as const;
export type AttachmentKind = (typeof attachmentKinds)[number];

/** Upload types we accept, by kind. Also usable as an <input accept> list. */
export const uploadTypes: Record<AttachmentKind, readonly string[]> = {
  photo: ["image/jpeg", "image/png", "image/webp", "image/avif", "image/heic", "image/heif", "image/gif"],
  document: ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/avif", "image/heic", "image/heif"],
};

/** What the vision model saw in a photo or scanned document. Suggestions are only ever applied by a person. */
export interface AttachmentAnalysis {
  /** One sentence, e.g. "Yellow DeWalt cordless drill with a battery pack." */
  description: string;
  /** All legible text, verbatim ("" if none) — for search. */
  text: string;
  suggestions: AttachmentSuggestions;
}

/** Item fields the model could fill in. Only fields it was confident about are present. */
export type AttachmentSuggestions = Partial<
  Pick<ItemInput, "name" | "brand" | "model" | "serialNumber" | "barcode" | "purchaseDate" | "purchasePriceCents" | "returnBy">
> & {
  /** From receipts: how many days the store takes it back (the return-by date is then the purchase date + this). */
  returnDays?: number;
  /** From warranty cards and manuals: how long it lasts, and who provides it. */
  warrantyMonths?: number;
  warrantyProvider?: string;
  /** From manuals: upkeep to repeat, e.g. "Clean the filter" every 3 months. */
  maintenance?: { title: string; intervalCount: number; intervalUnit: (typeof intervalUnits)[number] }[];
  /** From manuals: replacement parts and supplies with their part numbers — suggested under the item's Parts & supplies. */
  parts?: SuggestedPartReading[];
  /** One of the household's categories the model thought it belongs in (photos and receipts of a thing). */
  categoryId?: string;
  /** A receipt, invoice or order with several different products on it: each one (the other things it bought). */
  lines?: ReceiptLine[];
  /** The receipt's order number, and its invoice number, as printed: what tells it was added before. */
  orderNumber?: string;
  invoiceNumber?: string;
  /** Its lines were added (or "Not these"): kept, so it's still read as a receipt of several things, but not offered again. */
  linesHandled?: boolean;
  /** The fields the model said it read plainly off the file (not inferred) — the only ones the AI may fill in by itself. */
  sure?: string[];
};

/** The other things on a receipt, as a person ticked and corrected them, to add (each with a copy of the receipt). */
export const receiptLinesInput = z.object({
  lines: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        brand: z.string().trim().max(120).nullish(),
        model: z.string().trim().max(120).nullish(),
        quantity: z.number().int().min(1).max(100_000).default(1),
        priceCents: z.number().int().min(0).max(1_000_000_000).nullish(),
        categoryId: z.string().nullish(),
        /** The thing it's a part or supply for (an accessory of the printer it came with). */
        partOfItemId: z.string().min(1).nullish(),
        barcode: z.string().trim().regex(/^\d{8,14}$/).nullish(),
      }),
    )
    .min(1)
    .max(200),
  /** Where they go; left out, where the receipt's thing is. */
  locationId: z.string().nullish(),
  /** The receipt's own thing is an unnamed "New item" (the receipt photographed on its own): the first line becomes it. */
  intoItem: z.boolean().default(false),
  /** The line that's the receipt's own thing (not added): its photo from the invoice goes to that thing, if it has none. */
  ownLine: z.object({ name: z.string().trim().min(1).max(200), model: z.string().trim().max(120).nullish() }).nullish(),
});
export type ReceiptLinesInput = z.infer<typeof receiptLinesInput>;

/** One product on a receipt with several: what it was, and what one cost. */
export interface ReceiptLine {
  name: string;
  brand?: string;
  model?: string;
  /** For an accessory or supply: the model of the machine it's printed as being for ("R1"), to suggest it's a part of that. */
  fits?: string;
  /** Its UPC/EAN as the receipt prints it. */
  barcode?: string;
  /** Food or drink (groceries): starts unticked — not usually kept track of. */
  food?: boolean;
  quantity: number;
  /** The price paid for one, in cents. */
  priceCents?: number;
  /** One of the household's categories, if the model picked one. */
  categoryId?: string;
}

/** What of a receipt is already in Ferret (GET /attachments/{id}/lines). */
export interface ReceiptLinesKnown {
  /** Things already added from a receipt with the same order number: how many, and when the first was. */
  order?: { number: string; things: number; addedAt: string };
  /** For each of its lines, in order: the thing already in Ferret that's probably it, or null. */
  lines: ({ id: string; name: string } | null)[];
}

/** One of a thing's parts or supplies (Parts & supplies on its page): an item of the household's. */
export interface ItemPart {
  id: string;
  name: string;
  brand: string | null;
  /** Its part number. */
  model: string | null;
  quantity: number;
  minQuantity: number | null;
  /** At or below what's kept: it's on the shopping list. */
  low: boolean;
  photoId: string | null;
  place: string | null;
  /** Where to buy it: its first link that isn't an Amazon product. */
  link: { url: string; label?: string | null } | null;
  /** Its Amazon product: one in the cart. */
  amazonCart: string | null;
  /** Without one: a search on the household's Amazon for its part number. */
  amazonSearch: string | null;
  /** The maintenance task on this thing that uses it, if that's how it's linked. */
  task: string | null;
}

/** A part one of the thing's manuals lists that it doesn't have yet — tap to add it. */
export interface SuggestedPart extends SuggestedPartReading {
  attachmentId: string;
  filename: string;
}

export interface ItemParts {
  parts: ItemPart[];
  suggested: SuggestedPart[];
}

export const dismissPartInput = z.object({
  attachmentId: z.string().min(1).describe("The document that suggested it"),
  partNumber: z.string().trim().min(1).max(60).describe("Its part number, as suggested"),
});

/** A part a manual lists: "Drum collection bag", 717531, 5 to a package. */
export interface SuggestedPartReading {
  name: string;
  partNumber: string;
  packSize?: number;
}

/** null = not analysed (not configured, or not an image). */
export type AnalysisStatus = "pending" | "done" | "failed" | null;

/**
 * Whose files to list or add to, besides a thing's (its own route): exactly one of a property, a place, a maintenance
 * task (its own files and its done records') or one done record.
 */
export const fileOwnerQuery = z
  .object({
    propertyId: z.string().min(1).optional(),
    locationId: z.string().min(1).optional(),
    taskId: z.string().min(1).optional(),
    doneId: z.string().min(1).optional(),
  })
  .refine((o) => [o.propertyId, o.locationId, o.taskId, o.doneId].filter(Boolean).length === 1, { message: "Give one of propertyId, locationId, taskId or doneId" });
export type FileOwnerQuery = z.infer<typeof fileOwnerQuery>;

/** A property's, a place's or a task's file found by search (GET /attachments/search), with what it belongs to. */
export interface FileHit extends Attachment {
  of: { kind: "property" | "place" | "task"; id: string; name: string };
  /** The words around the match in its text, if it matched there. */
  snippet: string | null;
}

export interface Attachment {
  id: string;
  householdId: string;
  /** What it belongs to: exactly one of a thing, a property, a place, a (house-wide) maintenance task or an inbox entry. */
  itemId: string | null;
  propertyId: string | null;
  locationId: string | null;
  taskId: string | null;
  /** Waiting in the inbox, read but not anyone's yet. */
  inboxId?: string | null;
  /** A done record's invoice or photos: shown with the record too. */
  doneId: string | null;
  kind: AttachmentKind;
  filename: string;
  contentType: string;
  size: number;
  analysisStatus: AnalysisStatus;
  analysis: AttachmentAnalysis | null;
  suggestionsDismissedAt: string | null;
  createdAt: string;
  /** A small picture exists (`/attachments/:id/thumbnail`): a photo's, or a PDF's first page. */
  hasThumbnail: boolean;
  /** Only the small picture is kept: the original was removed to free space (`/content` then serves the small one). */
  originalRemoved: boolean;
  /** When it was made the item's main photo (its picture in lists); photos come newest choice first. */
  mainAt: string | null;
  /** A repair's photo or invoice (lib/repairs.ts). */
  repairId?: string | null;
}

// ── API response shapes ─────────────────────────────────────────────────────
export interface Item extends Omit<ItemInput, "origin" | "copyFilesFrom"> {
  id: string;
  householdId: string;
  createdAt: string;
  updatedAt: string;
  /** Where it came from (null: from before Ferret kept track, and the history didn't say). */
  origin: ItemOrigin | null;
  /** The spreadsheet's file name, the API key's name… */
  originDetail: string | null;
  /** One item's page (GET /items/:id): who added it. */
  addedBy?: string | null;
  /** Found in a room scan: its photos are at /room-scans/:id. */
  roomScanId?: string | null;
  /** Fields the AI filled in by itself, until a person confirms or edits them (by field: "brand", "warranty"…). */
  aiFilled?: Record<string, AiFill> | null;
  /** The AI's latest replacement-cost estimate — a suggestion; `replacementCents` is what a person set. */
  replacementEstimate?: { cents: number; reasoning: string; at: string } | null;
  /** Since when nobody can find it ("Can't find it"): cleared when it's found, or given up as lost. */
  missingSince?: string | null;
  /** Away from where it belongs since (packed with a kit, "in the car"): its place is where it goes back. */
  awaySince?: string | null;
  /** What someone said about where it is ("in the car", "Yellowstone trip"). */
  awayNote?: string | null;
  /** The kit it was packed with. */
  awayKitId?: string | null;
  /** What NHTSA says about its VIN (a Vehicles field, or a serial number that is one) — suggestions, applied by tapping. */
  vehicle?: VehicleInfo | null;
  /** A trading card: which one, and the finish owned (lib/cards.ts). */
  card?: ItemCard | null;
  /** A LEGO set, coin or comic: which one in its collector catalog (lib/collectibles.ts). */
  collectible?: ItemCollectible | null;
  /** A graded coin or card: who graded it and its certificate (lib/graded.ts). */
  graded?: ItemGraded | null;
  /** A device whose software support is tracked (lib/support.ts). */
  support?: ItemSupport | null;
  /** A vehicle's confirmed EPA fuel economy entry (lib/fuel-economy.ts). */
  fuelEconomy?: ItemFuelEconomy | null;
}

/** A VIN decoded by NHTSA's vPIC (the server admin switches vehicle look-ups on in Settings → Server). */
export interface VehicleInfo {
  vin: string;
  /** "pending" while it's being looked up; "found", or "unknown" when NHTSA couldn't decode it. */
  status: "pending" | "found" | "unknown";
  make: string | null;
  model: string | null;
  year: number | null;
  trim: string | null;
  body: string | null;
  /** e.g. "3.0 L V6, gasoline". */
  engine: string | null;
  drive: string | null;
  decodedAt: string | null;
}

export interface Paged<T> {
  data: T[];
  total: number;
  limit: number;
  offset: number;
}

/** Why an item matched a search: its words, or (semantic search) its meaning — maybe inside a document. */
export interface SearchHit {
  via: "words" | "meaning";
  /** Embedding similarity (0–1). */
  score?: number;
  /** Reranker relevance (0–1), when a reranker is configured. */
  relevance?: number;
  /** For matches inside a document: which one, and the passage that matched. */
  attachmentId?: string;
  filename?: string;
  snippet?: string;
}

// ── Ask Ferret: answers from your own inventory, with sources ───────────────
export const askInput = z.object({ question: z.string().trim().min(3).max(500) });
export type AskInput = z.infer<typeof askInput>;

export interface AskCitation {
  /** The thing it's about — or, for a property's, a place's or a task's own document, `of` instead. */
  itemId?: string;
  itemName?: string;
  of?: FileHit["of"];
  /** Set when the answer came from inside a document. */
  attachmentId?: string;
  filename?: string;
  /** The document's section it came from ("11 Descaling"), when it has headings. */
  section?: string;
  /** The start of that part of the document: the viewer opens at its page. */
  near?: string;
  /** The question's words to mark there ("descale"). */
  find?: string;
}

/** Settings → Server → Ask Ferret: the answering model's context size, which decides how much Ask reads. */
export const askSettingsInput = z.object({ contextTokens: z.number().int().min(2048).max(2_097_152).nullable() });
export interface AskSettings {
  contextTokens: number;
  /** Not set by the admin: the default. */
  isDefault: boolean;
  default: number;
  /** About how many characters of things and documents a question reads — and a how-to question (more room for the reply). */
  readChars: number;
  readCharsHowTo: number;
}

/**
 * Settings → Server → AI prompts (the server admin): extra instructions added to the end of one of Ferret's built-in
 * prompts. Added to, never replacing — the reply's shape and Ferret's rules stay, and fixes to the prompts still arrive.
 */
export const promptKinds = ["photo", "document", "describe", "roomScan", "ask"] as const;
export type PromptKind = (typeof promptKinds)[number];
export const promptExtraInput = z.object({ extra: z.string().trim().max(PROMPT_EXTRA_MAX).nullable() });
export interface PromptSetting {
  kind: PromptKind;
  /** The admin's extra instructions; null = the built-in prompt as it is. */
  extra: string | null;
  /** The built-in prompt as the model gets it, with placeholders where a household's own details go. */
  builtIn: string;
}

export interface AskAnswer {
  answer: string;
  /** False when the inventory doesn't say — the answer then explains that rather than guessing. */
  found: boolean;
  citations: AskCitation[];
}

// ── Searching inside one item ───────────────────────────────────────────────
/** Words to find in one item's own text: its documents, what its photos say, its warranties and notes. */
export const itemFindQuery = z.object({ q: z.string().trim().min(1).max(200) });

/** A passage of one item's text that has the words searched for. */
export interface ItemPassage {
  /** Where it's from: a document, a photo's text, a warranty, or the item's own description and notes. */
  source: "document" | "photo" | "warranty" | "item";
  /** The file's name, the warranty's provider, or "Description" / "Notes". */
  label: string;
  /** The document's section it's in ("8.2 Cleaning and bag inspection"), when it has headings. */
  heading?: string;
  attachmentId?: string;
  warrantyId?: string;
  /** A short window around the first match ("…" where it's cut). */
  snippet: string;
  /** Where the matched words are in the snippet: [start, end) character offsets. */
  marks: [number, number][];
  /** The whole passage, to show when it's opened. */
  text: string;
}

export interface ItemFindResult {
  passages: ItemPassage[];
  /** How many passages matched (more than listed when there are many). */
  total: number;
}

/** An item as lists show it: plus a photo to recognise it by and where it's kept. */
export interface ItemListing extends Item {
  /** The box it's in, if any. */
  container: { id: string; name: string } | null;
  /** For boxes: how many things are directly inside. */
  contents: number;
  /** Its QR label's code, if it has one. */
  labelCode: string | null;
  /** On an item's own page (GET /items/:id): labels people brought — asset tags, stickers from elsewhere. */
  ownLabels?: OwnLabel[];
  /** "Electronics › TV" */
  category: string | null;
  /** The first photo, for a thumbnail (`/attachments/:id/thumbnail`). */
  photoId: string | null;
  /** "Highland House › Garage › Shelf 2" */
  place: string | null;
  /** Lent out (or borrowed) right now. */
  loan: { direction: LoanDirection; person: string; since: string; dueOn: string | null } | null;
  /** When its QR label or barcode was last scanned to it, by whom (their name), and how. */
  lastScanned: { at: string; by: string | null; how: SightingHow } | null;
  /** One item's page (GET /items/:id), for a thing imported from Home Assistant: its device page there. */
  homeAssistantUrl?: string | null;
  /** One item's page (GET /items/:id): iFixit's page for it, when its brand and model surely match one (repair guides on). */
  repairGuide?: { title: string; url: string } | null;
  /** One item's page (GET /items/:id): its how-to videos (YouTube). */
  videos?: TaskVideo[];
  /** One item's page (GET /items/:id): what replaced it, and what it replaced. */
  replacedBy?: { id: string; name: string } | null;
  replaces?: { id: string; name: string }[];
  /** One item's page (GET /items/:id): how long it should last and when it's likely due (null: no lifespan known). */
  lifespan?: ItemLifespan | null;
  /** When it was last seen at all (scanned, "Still here", a room review), by whom, which way — null if never. */
  lastSeen: { at: string; by: string | null; kind: SightingKind; how: SightingHow } | null;
  /** Away from where it belongs: since when, the note, and the kit it was packed with (its name). */
  away: { since: string; note: string | null; kit: { id: string; name: string } | null } | null;
}

/** Every property with its locations as a tree (`GET /locations/tree`). */
export interface LocationNode {
  id: string;
  name: string;
  path: string;
  /** Items kept right here (not counting nested locations). */
  itemCount: number;
  /** What those items are worth (value, else price paid, × quantity), in cents. */
  valueCents: number;
  /** Items here and in every place nested inside it. */
  totalCount: number;
  /** What all of those are worth, in cents. */
  totalValueCents: number;
  children: LocationNode[];
}
export interface PlacesTree {
  properties: {
    id: string;
    name: string;
    type: (typeof propertyTypes)[number];
    /** Address, year built, value, notes. */
    details: Pick<PropertyInput, "street" | "city" | "region" | "postalCode" | "country" | "yearBuilt" | "valueCents" | "notes">;
    locations: LocationNode[];
  }[];
  unplacedItems: number;
  /** Map pictures of addresses are switched on (GET /properties/:id/map). */
  maps: boolean;
}

export interface ItemSearch extends Paged<ItemListing> {
  /** For lists (not searches): what every matching item is worth, in cents. */
  valueCents?: number;
  /** Present for searches (`q`): why each item matched. */
  hits?: Record<string, SearchHit>;
  /**
   * Searches asked with `judge=later`: how many maybe-matches are left out for now — ask again with `judge=now` for the
   * checked answer (the chat model decides which of them are what was meant).
   */
  checking?: number;
  /** Searches whose words matched nothing: the same search with a misspelt word corrected ("vacum" → "vacuum"), when that finds something. */
  suggestion?: string;
  /** Lists asked with `fold=category`: this page's folded categories (before its things). */
  folded?: FoldedCategory[];
  /** Lists asked with `fold=category`: rows to page through — folded categories + the things not in them. */
  rows?: number;
}

/** How many matching things a category needs before a folded list shows it as one row. */
export const FOLD_AT = 10;

/** A category shown as one row in a folded list. */
export interface FoldedCategory {
  categoryId: string;
  name: string;
  /** "3D printing › Filament". */
  path: string;
  /** Matching things in it (not its subcategories). */
  count: number;
  valueCents: number;
  /** A few of its things' first photos. */
  photoIds: string[];
}

// ── Households: roles and invitations ───────────────────────────────────────
/** viewer = can look and ask, but not change anything. Owners and admins manage members. */
export const householdRoles = ["owner", "admin", "member", "viewer"] as const;
export type HouseholdRole = (typeof householdRoles)[number];

/** What an invitation link shows before (and after) signing in. */
export interface InvitationPreview {
  email: string;
  role: string;
  status: "pending" | "accepted" | "rejected" | "canceled" | "expired";
  householdName: string;
  inviterName: string;
}

// ── Overview (the dashboard) ────────────────────────────────────────────────
export interface ValueGroup {
  name: string;
  valueCents: number;
  items: number;
  itemsWithoutValue: number;
}

export interface Overview {
  /** Value = current value, or else purchase price, times quantity. */
  total: Omit<ValueGroup, "name">;
  properties: number;
  locations: number;
  byProperty: ValueGroup[];
  /** `locationId`: the room (absent for "Not placed"). */
  byRoom: (ValueGroup & { locationId?: string })[];
  /** By top-level category — what an insurer asks for. */
  byCategory: ValueGroup[];
  mostValuable: { id: string; name: string; valueCents: number }[];
  /** The value of what's here now, by the month it came in (bought, else added) — oldest first; a running total is "worth over time". */
  byMonth: { month: string; valueCents: number }[];
  /** Ending within 60 days, or ended in the last 30. */
  warranties: (Pick<Warranty, "id" | "itemId" | "provider" | "endsOn" | "status"> & { itemName: string })[];
  missing: Record<MissingDetail, number>;
  /** Warranty claims still waiting on the provider. */
  openClaims: WarrantyClaim[];
  /** Open tasks: how many are overdue or due within 14 days, and the next few. */
  maintenance: { overdue: number; due: number; next: MaintenanceTask[] };
  /**
   * The newest changes: up to 12 made by people (anyone in the household, through the app, a key or Claude) and up to 12
   * Ferret made itself (`actorName` null and `via` "ferret": recall checks, AI fill-in…), newest first.
   */
  activity: { id: string; action: string; summary: string | null; via: string; actorName: string | null; entityType: string; entityId: string; /** The item it's about, if it still exists. */ itemId: string | null; /** It's about a thing now in Recently deleted. */ deletedItem: boolean; createdAt: string }[];
  /** The newest things added (not gone), as photo cards — up to ten. */
  recentlyAdded: ThingCard[];
  /** The next warranty to end after today (any distance away), for the Warranties number when none end within 60 days. */
  nextWarranty: { itemId: string; itemName: string; endsOn: string } | null;
  /** The picture (an attachment id) of each thing the dashboard names — its cards' thumbnails. Things without one are left out. */
  photos: Record<string, string>;
  /** Running low: how many things to buy, how many have run out, and the first few. */
  shopping: { count: number; out: number; next: ShoppingItem[] };
  /** Keeping track (lib/room-reviews.ts): things not seen in a year, things nobody can find, and the room checked longest ago. */
  tracking: TrackingSummary;
  /** Replacement forecast (lib/lifespans.ts): past their typical life, and the next five years. */
  replacements: { past: ForecastYear; years: ForecastYear[] };
}

/**
 * A thing as a photo card on the dashboard (Recently viewed, Recently added): `at` is when it was opened or added.
 */
export interface ThingCard extends Pick<ItemListing, "id" | "name" | "photoId" | "place" | "container" | "category" | "disposition" | "brand" | "model" | "graded"> {
  at: string;
  /** The collection it's in (Baseball cards…). */
  collection: { id: string; name: string } | null;
  /** What one is worth: its value, else what was paid. */
  worthCents: number | null;
}

// ── The dashboard's layout (each person's own) ──────────────────────────────
export const dashboardLayout = z.object({
  /** Sections in the order they're shown; ones missing (new since) go after, in Ferret's order. */
  order: z.array(z.enum(DASHBOARD_SECTIONS)).max(DASHBOARD_SECTIONS.length),
  hidden: z.array(z.enum(DASHBOARD_SECTIONS)).max(DASHBOARD_SECTIONS.length),
  /**
   * How a wide screen lays them out: "auto" (two columns Ferret balances by height) or "chosen" (each section's `sides`:
   * a full-width one spans the page at its place in the order; the ones between sit in their two columns). A phone is
   * one column in `order` either way.
   */
  arrange: z.enum(["auto", "chosen"]).default("auto"),
  sides: z.partialRecord(z.enum(DASHBOARD_SECTIONS), z.enum(DASHBOARD_SIDES)).default({}),
});
export type DashboardLayout = z.infer<typeof dashboardLayout>;

// ── Getting started (each person's own) ─────────────────────────────────────
/** Getting started: the goals the person chose, whether they hid it, and the counts its steps are ticked from. */
export interface SetupProgress {
  goals: SetupGoal[];
  hidden: boolean;
  counts: {
    /** Things owned (not gone, not wanted). */
    owned: number;
    /** …with a value or a price paid. */
    valued: number;
    /** …with a receipt or manual. */
    withDocument: number;
    coverageLimits: number;
    boxes: number;
    /** Things in a box. */
    packed: number;
    labels: number;
    /** Things with a model number — appliances read from their label, mostly. */
    withModel: number;
    /** Maintenance tasks, open or done. */
    tasks: number;
    /** This person's ways of hearing about them: push on a device, a calendar feed, or another app. */
    reminders: number;
    collections: number;
    inCollections: number;
  };
}

/** Only what's sent changes. */
export const setupInput = z.object({
  goals: z.array(z.enum(SETUP_GOALS)).max(SETUP_GOALS.length).optional(),
  hidden: z.boolean().optional(),
});
export type SetupInput = z.infer<typeof setupInput>;

// ── Lifespans and the replacement forecast ──────────────────────────────────
/**
 * How long a thing should last and when it's likely due for replacement — an estimate, never advice to replace it.
 * `source`: this thing's own lifespan, its category's (`from`: the category), or the typical one for its kind (`from`:
 * "refrigerator").
 */
export interface ItemLifespan {
  years: number;
  source: "item" | "category" | "typical";
  from: string | null;
  /** For a typical lifespan: its key in TYPICAL_LIFESPANS ("refrigerator"). */
  kind?: string;
  /** When its life started: installed (installedOn), else bought (purchaseDate), else added to Ferret. */
  since: string;
  sinceFrom: "installed" | "bought" | "added";
  /** The year it's likely due: since + years. */
  dueYear: number;
  /** Already past its typical life. */
  past: boolean;
  /** What replacing it might cost (× quantity): today's replacement cost if set, else what was paid, else its value. */
  costCents: number | null;
  costFrom: "replacement" | "price" | "value" | null;
}

export interface ForecastYear {
  year: number;
  /** Things due (that year, or for `past`: already past their typical life). */
  items: number;
  /** What replacing them might cost, of those with a price. */
  cents: number;
  /** Of those, how many have no price to go by. */
  unpriced: number;
}

/** GET /replacements: things with a lifespan, by the year they're likely due. */
export interface ReplacementForecast {
  past: ForecastYear;
  years: ForecastYear[];
  items: (Pick<ItemListing, "id" | "name" | "place" | "photoId" | "quantity"> & { lifespan: ItemLifespan })[];
  /** Things Ferret has no lifespan for (no override, category or typical match), not counting boxes. */
  unknown: number;
}

// ── Last seen, room reviews, can't find ─────────────────────────────────────
export interface TrackingSummary {
  /** Things added more than a year ago and not seen (scanned, "Still here", a room review) since. */
  notSeenYear: number;
  /** Things marked "Can't find it". */
  misplaced: number;
  /** The place with things in it that was reviewed longest ago (never reviewed first, the fullest of those first). */
  nextRoom: RoomToReview | null;
}

export interface RoomToReview {
  locationId: string;
  /** "Highland House › Garage" */
  path: string;
  /** Things kept right there (in boxes there too). */
  items: number;
  /** When its last room review was finished — null if it never was. */
  reviewedAt: string | null;
  /** A review started and not finished: how far it got. */
  open: { done: number; startedAt: string } | null;
}

export const reviewOutcomes = ["here", "moved", "gone", "missing"] as const;
export type ReviewOutcome = (typeof reviewOutcomes)[number];

export const reviewItemBody = z.object({
  outcome: z.enum(reviewOutcomes),
  /** "moved": where to. */
  locationId: z.string().optional(),
});

/** A room review (GET /room-reviews/:locationId): what's there, and what's been checked. */
export interface RoomReview {
  locationId: string;
  path: string;
  /** The review under way (null: none started — POST starts one). */
  review: { id: string; startedAt: string; startedBy: string | null } | null;
  /** When the last one was finished. */
  reviewedAt: string | null;
  /** Not yet checked in this review: what's in the room, boxes with how many things in them, loose things. */
  toCheck: ItemListing[];
  /** Checked in this review, newest first. */
  checked: (ItemListing & { outcome: ReviewOutcome; checkedAt: string })[];
  /** Places inside this one that have things in them (each reviewed on its own). */
  inside: { locationId: string; name: string; items: number }[];
}

// ── Away and kits ───────────────────────────────────────────────────────────
/** POST /items/:id/away: it's not where it belongs right now ("in the car"). A box takes what's in it along. */
export const awayInput = z.object({ note: z.string().trim().max(200).nullish() });
export type AwayInput = z.infer<typeof awayInput>;

/** A kit: a tag used as one — things that go together, wherever each is kept (lib/kits.ts). */
export interface KitSummary {
  id: string;
  name: string;
  /** Things in it (owned; a box counts once). */
  things: number;
  /** How many of them are packed (away with this kit). */
  packed: number;
  /** Wanted things with its tag: still to get. */
  toGet: number;
  /** When it was last checked through. */
  checkedAt: string | null;
}

/** One kit (GET /kits/:id): its things, each with where it belongs and whether it's packed, and what's still to get. */
export interface Kit extends KitSummary {
  /** Owned things with the tag, by name. Packing a box packs what's in it too. */
  items: (ItemListing & { packed: boolean })[];
  /** Wanted things with the tag (on the Shopping list too). */
  wanted: ItemListing[];
  /** When packed: the note given ("Yellowstone trip"), from the most recent packing. */
  packedNote: string | null;
  packedSince: string | null;
}

/** POST /kits/:id/pack: these things (none: everything not packed yet), with an optional note. */
export const kitPackInput = z.object({
  itemIds: z.array(z.string()).max(500).optional(),
  note: z.string().trim().max(200).nullish(),
});
export type KitPackInput = z.infer<typeof kitPackInput>;

/** POST /kits/:id/unpack: these things put back (none: everything packed with the kit). */
export const kitUnpackInput = z.object({ itemIds: z.array(z.string()).max(500).optional() });
export type KitUnpackInput = z.infer<typeof kitUnpackInput>;

/** POST /kits/:id/checked: a check of the kit finished — how many things were there, and how many couldn't be found. */
export const kitCheckedInput = z.object({ here: z.number().int().min(0), missing: z.number().int().min(0) });
export type KitCheckedInput = z.infer<typeof kitCheckedInput>;

// ── Reading (lib/reading.ts): each person's own, about book things ───────────────────────────────────────
export const readingFormats = ["print", "ebook", "audio"] as const;
export type ReadingFormat = (typeof readingFormats)[number];
/** "abandoned" is "didn't finish". */
export const readingStatuses = ["none", "reading", "finished", "abandoned"] as const;
export type ReadingStatus = (typeof readingStatuses)[number];

/**
 * PUT /items/:id/reading: the person's own reading of a book thing — only what's sent changes. A status starts or
 * ends a read (on `on`, default today); progress is for one format (default print) and starts a read if none is open.
 */
export const readingInput = z.object({
  status: z.enum(readingStatuses).optional().describe("reading (started), finished, abandoned (didn't finish) or none"),
  toRead: z.boolean().optional().describe("On the person's own to-read list (private)"),
  rating: z.number().int().min(1).max(5).nullish().describe("1–5 stars, private to the person (null: none)"),
  format: z.enum(readingFormats).optional().describe("Which copy: print (the thing), ebook or audio"),
  percent: z.number().min(0).max(100).nullish(),
  page: z.number().int().min(0).max(100000).nullish(),
  seconds: z.number().int().min(0).max(1000000).nullish().describe("Where in the audiobook, in seconds"),
  on: z.iso.date().optional().describe("The day it started or ended, yyyy-mm-dd (default today)"),
});
export type ReadingInput = z.infer<typeof readingInput>;

/** PATCH /items/:id/reads/:readId: correct one read's dates, format or how it ended. */
export const readPatch = z.object({
  format: z.enum(readingFormats).optional(),
  startedOn: z.iso.date().nullish(),
  finishedOn: z.iso.date().nullish(),
  outcome: z.enum(["finished", "abandoned"]).optional(),
});
export type ReadPatch = z.infer<typeof readPatch>;

export interface ReadingProgress {
  format: ReadingFormat;
  percent: number | null;
  page: number | null;
  seconds: number | null;
  /** "hand", or the reading server it came from. */
  source: string;
  updatedAt: string;
}
export interface ItemReadEntry {
  id: string;
  format: ReadingFormat;
  startedOn: string | null;
  finishedOn: string | null;
  outcome: "finished" | "abandoned";
}
/** GET /items/:id/reading: the person's own reading, and what the rest of the household is doing with it. */
export interface ItemReading {
  /** A book thing: an ISBN barcode, or a book or comic collectible. Others have no reading. */
  isBook: boolean;
  status: ReadingStatus;
  toRead: boolean;
  rating: number | null;
  progress: ReadingProgress[];
  /** Newest first; the open one (started, not finished) has no finishedOn. */
  reads: ItemReadEntry[];
  /** How many times the person finished it. */
  timesRead: number;
  /** Everyone else in the household who is reading it or has: status only (to-read and ratings are private). */
  household: { name: string; status: ReadingStatus; format: ReadingFormat | null; finishedOn: string | null }[];
  /** Reading it: where to pick it up on a book server (as ReadingBook.open), for Continue in Kavita. */
  open?: { url: string; server: string; format: "ebook" | "comic" | "audio" | "pdf" };
}
/** A book on the Reading screen: the thing (as a list shows it) and the person's reading of it. */
export interface ReadingBook {
  item: ItemListing;
  status: ReadingStatus;
  toRead: boolean;
  /** The furthest along of its formats. */
  progress: ReadingProgress | null;
  finishedOn: string | null;
  /** Who else is reading it now (names). */
  alsoReading: string[];
  /** On Continue: where to pick it up — its copy on the server the person's progress comes from (else any of its
   * copies in that format), opened in the server's reader where it has one (Kavita). */
  open?: { url: string; server: string; format: "ebook" | "comic" | "audio" | "pdf" };
  /** On Continue: the servers keeping the person's place in this book (their own key), to read it from now. */
  keptBy?: { id: string; name: string }[];
}
/** GET /reading: the Reading screen's shelves, for the person asking. */
export interface ReadingShelves {
  continue: ReadingBook[];
  toRead: ReadingBook[];
  readThisYear: { year: number; count: number; books: ReadingBook[] };
  /** Collections whose things have an order (a series, issues) or that are a catalog series: owned and wanted; `total`
   * volumes out when it's a catalog series, and whether it's followed. */
  series: { id: string; name: string; owned: number; wanted: number; photoId: string | null; total: number | null; followed: boolean }[];
  recent: ReadingBook[];
  /** Each person's books finished this year (the household sees counts). */
  household: { name: string; count: number }[];
}

// ── Reading servers (lib/reading-servers.ts) ────────────────────────────────
export const readingServerKinds = ["calibre", "kavita", "komga", "audiobookshelf", "calibre-web", "calibre-web-automated", "booklore", "opds"] as const;
export type ReadingServerKind = (typeof readingServerKinds)[number];

/** PUT /reading-servers (new) or PATCH /reading-servers/:id: the server, its address and how Ferret signs in. */
export const readingServerInput = z.object({
  kind: z.enum(readingServerKinds),
  name: z.string().trim().min(1).max(60).optional(),
  url: z.url().max(500),
  /** Kavita, Komga, Audiobookshelf: an API key. Left out on a change: keep the one saved. */
  key: z.string().trim().min(1).max(500).optional(),
  /** Calibre, Komga and OPDS feeds: a user name and password (HTTP Basic). */
  username: z.string().trim().min(1).max(200).optional(),
  password: z.string().max(500).optional(),
});
export type ReadingServerInput = z.infer<typeof readingServerInput>;

/** A household's reading server as Settings shows it (never its sign-in). */
export interface ReadingServerSummary {
  id: string;
  kind: ReadingServerKind;
  name: string;
  url: string;
  host: string;
  /** How it signs in: a key, a user name (shown), or nothing. */
  signIn: { kind: "key" } | { kind: "password"; username: string } | { kind: "none" };
  version: string | null;
  titles: number | null;
  /** Its titles linked to things, and the ones that might be (more than one thing fits). */
  linked: number;
  toCheck: number;
  lastSyncAt: string | null;
  lastError: string | null;
  createdAt: string;
  /** It can bring each person's own progress (Kavita), with their own key. */
  progress: boolean;
  /** The person asking's own account on it, when they connected one (never their key). */
  mine: { user: string | null; lastSyncAt: string | null; lastError: string | null } | null;
}

// ── A collection that's a series in a book catalog (lib/series.ts) ──

export const seriesSources = ["hardcover", "comicvine"] as const;
export type SeriesSource = (typeof seriesSources)[number];

/** One volume (or issue) of a series, as its catalog lists it. */
export interface SeriesVolume {
  /** Its place in the series (1.5 for a novella between 1 and 2). */
  position: number;
  /** As the catalog writes it ("1-2", "Annual 1"), when that isn't just the number. */
  label: string | null;
  title: string;
  /** yyyy-mm-dd, when known; a date ahead is a volume not out yet. */
  released: string | null;
  isbn: string | null;
  cover: string | null;
  url: string | null;
}

/** A series from Hardcover or Comic Vine, kept in the shared collector book. */
export interface SeriesInfo {
  source: SeriesSource;
  id: string;
  name: string;
  author: string | null;
  /** The catalog says no more are coming. */
  complete: boolean | null;
  url: string | null;
  volumes: SeriesVolume[];
}

/** A series found by name, to pick from. */
export interface SeriesHit {
  source: SeriesSource;
  id: string;
  name: string;
  author: string | null;
  /** How many books or issues it has. */
  count: number | null;
  /** A few of its titles, or its years, to tell series of the same name apart. */
  about: string | null;
}

/** What a collection keeps of its series (collection.series). */
export interface CollectionSeriesLink {
  source: SeriesSource;
  id: string;
  name: string;
  /** Watched every day: a volume that comes out shows in the bell. */
  followed: boolean;
  /** Volumes already out when it was last checked (positions), so only new ones are news. */
  known: number[];
  /** Volumes that came out since it was followed, not yet wanted, owned or put aside (positions). */
  news: number[];
}

export type SeriesVolumeState = "owned" | "wanted" | "elsewhere" | "missing" | "coming";

export interface CollectionSeriesView {
  link: { source: SeriesSource; id: string; name: string; followed: boolean; url: string | null } | null;
  /** The series' catalogs this server can ask (Hardcover connected, Comic Vine's key saved). */
  sources: SeriesSource[];
  author: string | null;
  complete: boolean | null;
  volumes: (SeriesVolume & {
    state: SeriesVolumeState;
    /** The thing that is it (owned or wanted). */
    itemId: string | null;
    /** Book servers it's on, when no one owns it ("elsewhere"). */
    servers: string[];
    /** It came out since the series was followed. */
    isNew: boolean;
  })[];
  /** When the catalog was last asked. */
  checkedAt: string | null;
}

/** PUT /collections/:id/series. */
export const collectionSeriesInput = z.object({
  source: z.enum(seriesSources),
  id: z.string().trim().min(1).max(40),
  followed: z.boolean().default(true),
});
/** POST /collections/:id/series/want — a missing volume onto the want list. */
export const seriesWantInput = z.object({ position: z.number().min(-100000).max(1000000) });

/** PUT /reading-servers/:id/me: the person's own key there (their progress, "mark read"). */
export const readingServerMeInput = z.object({ key: z.string().trim().min(1).max(500) });

/** A title on a reading server, as a thing's page or an ISBN scan shows it. */
export interface ReadingSourceView {
  id: string;
  serverId: string;
  /** The server's name ("Kavita"). */
  server: string;
  kind: ReadingServerKind;
  format: "ebook" | "comic" | "audio" | "pdf";
  title: string;
  authors: string[];
  series: string | null;
  position: number | null;
  /** Its page on the server, to open there; null when there's none. */
  url: string | null;
  /** No longer on the server since. */
  goneSince: string | null;
  matchedBy: "isbn" | "title" | "series" | "tap" | null;
}
/** GET /reading-servers/search: a title found by a person's search, and the thing it's already linked to, if any. */
export interface ReadingSourceFound extends ReadingSourceView {
  linkedTo: { id: string; name: string } | null;
}

/** GET /items/:id/reading-sources: its copies on the household's servers, and titles that might be it. */
export interface ItemReadingSources {
  linked: ReadingSourceView[];
  maybe: ReadingSourceView[];
}

// ── Insurance export ────────────────────────────────────────────────────────
/** One item as the insurance export lists it (CSV columns and the printable report). */
export interface ExportRow {
  id: string;
  /** Only in a lost-or-stolen export: what happened, and when. */
  disposition?: ItemDisposition | null;
  disposedOn?: string | null;
  name: string;
  /** "Highland House › Garage › Shelf 2" */
  place: string | null;
  box: string | null;
  category: string | null;
  tags: string[];
  brand: string | null | undefined;
  model: string | null | undefined;
  serialNumber: string | null | undefined;
  quantity: number;
  condition: string | null | undefined;
  purchaseDate: string | null | undefined;
  installedOn?: string | null;
  purchasePriceCents: number | null | undefined;
  valueCents: number | null | undefined;
  /** Value (or price paid) × quantity. */
  totalValueCents: number | null;
  /** What replacing one new would cost (set by a person — maybe from the AI's estimate). */
  replacementCents?: number | null;
  photos: number;
  documents: number;
  /** For the report's thumbnail. */
  photoId: string | null;
  /** Latest warranty end date. */
  warrantyEnds: string | null;
  description: string | null | undefined;
  notes: string | null | undefined;
}

// ── Barcode → product (a product database such as UPCitemdb) ───────────────
/** What a product database knows about a barcode. */
export interface ProductInfo {
  barcode: string;
  title: string;
  brand?: string;
  model?: string;
  description?: string;
  /** The database's own category path, e.g. "Electronics > Audio > Headphones". */
  category?: string;
  images: string[];
  /** Median of current store prices (outliers happen), and the range ever recorded, in cents. */
  typicalPriceCents?: number;
  lowestPriceCents?: number;
  highestPriceCents?: number;
  source: string;
  /** The prices' currency (ISO 4217): UPCitemdb's are US dollars, from US stores. Assume USD when missing. */
  currency?: string;
  /** A book (looked up by its ISBN): `brand` holds its author(s). Music (a CD's or record's barcode, from
   * MusicBrainz): `brand` holds the artist, `description` the format, year and label. */
  kind?: "book" | "music";
  /** A book's details, field by field — merged from every book source that knew it (lib/books.ts). */
  book?: BookDetails;
}

/** What the book sources say about one book. `from`: which source each field came from ("Google Books"). */
export interface BookDetails {
  title: string;
  subtitle?: string;
  authors?: string[];
  publisher?: string;
  /** As the source wrote it: "2019", "May 2019", "2019-05-14". */
  published?: string;
  pages?: number;
  /** What it's about (a blurb). */
  synopsis?: string;
  subjects?: string[];
  series?: string;
  /** ISO 639-1 ("en"), when a source says. */
  language?: string;
  /** Cover pictures, best first. */
  covers?: string[];
  from?: Partial<Record<BookField, string>>;
}
export type BookField = "title" | "subtitle" | "authors" | "publisher" | "published" | "pages" | "synopsis" | "subjects" | "series" | "language" | "covers";

/** What Ferret knows about a scanned barcode: from its own barcode book, or the online database. */
export interface BarcodeMatch {
  barcode: string;
  name: string;
  brand?: string | null;
  model?: string | null;
  /** "ferret": someone saved an item with it; "upcitemdb": from the online database. */
  source: "ferret" | "upcitemdb" | "openlibrary" | "googlebooks" | "musicbrainz" | "openfacts";
  /** Which database said so, in words ("Open Food Facts", "UPCitemdb"…), when it wasn't the household. */
  sourceName?: string;
  /** From the online database, when it was asked. */
  images: string[];
  typicalPriceCents?: number;
  /** typicalPriceCents' currency (UPCitemdb: USD) — not necessarily the household's. */
  priceCurrency?: string;
  category?: string;
  /** The online database's "about" line (a record's format, year and label). */
  description?: string;
  kind?: ProductInfo["kind"];
}

/** An item's product suggestions from its barcode. */
export interface ItemProduct {
  /** off: no product database configured; none: nothing known about this barcode (or no barcode). */
  status: "off" | "none" | "pending" | "found" | "dismissed";
  product?: ProductInfo;
  /** The product's images already among the thing's photos (by address). */
  added?: string[];
}

// ── QR labels (boxes, shelves) ─────────────────────────────────────────────
/** Exactly one of itemId / locationId. */
export const labelTarget = z
  .object({ itemId: z.string().min(1).optional(), locationId: z.string().min(1).optional() })
  .refine((t) => Boolean(t.itemId) !== Boolean(t.locationId), { message: "Give an itemId or a locationId" });
export type LabelTarget = z.infer<typeof labelTarget>;

/** A label someone brought (an asset tag, a sticker from elsewhere) on an item: scanning it opens the item. */
export interface OwnLabel {
  id: string;
  /** As scanned (product codes as 13-digit EAN). */
  code: string;
}

export const attachLabelInput = z
  .object({ code: z.string().trim().min(1).max(500), itemId: z.string().min(1).optional(), locationId: z.string().min(1).optional() })
  .refine((t) => Boolean(t.itemId) !== Boolean(t.locationId), { message: "Give an itemId or a locationId" });
export type AttachLabelInput = z.infer<typeof attachLabelInput>;

export interface Label {
  code: string;
  householdId: string;
  /** What it opens; neither = a blank label waiting to be stuck on something. */
  item: { id: string; name: string; isContainer: boolean } | null;
  location: { id: string; path: string } | null;
}

// ── Needs attention (the bell) ──────────────────────────────────────────────
/** Something to act on now; it disappears once it's dealt with (no read/unread state). */
export interface AttentionItem {
  kind: "maintenance" | "warranty" | "return" | "claim" | "review" | "roomscan" | "backup" | "shopping" | "loan" | "recall" | "coverage" | "service" | "ai" | "seen" | "paperless" | "support" | "library";
  /** urgent: overdue / today; soon: coming up or waiting. */
  severity: "urgent" | "soon";
  /** The thing it's about (task, warranty, claim or item id; a backup's run id). */
  id: string;
  title: string;
  detail: string;
  /** The item to open, if there is one (maintenance on a place has none). */
  itemId: string | null;
  /** When it's due / ends / was filed (yyyy-mm-dd), for sorting. */
  date: string | null;
  /** Where in the app it's dealt with, when that isn't the item or its kind's screen (`#/…`). */
  href?: string;
  /** A photo to show beside it (a new item from a photo: the photo it was made from). */
  photoId?: string;
}

// ── Room scans: photograph a room, the vision model lists what's in it ──────
export const roomScanStatuses = ["pending", "ready", "failed", "done"] as const;
export type RoomScanStatus = (typeof roomScanStatuses)[number];

/** Something found in a room photo (or added by hand in the review). */
export interface RoomScanCandidate {
  name: string;
  /** The household's category the model chose, if any. */
  categoryId: string | null;
  quantity: number;
  /** Which photo (0-based). */
  photo: number;
  /** Where in the photo, as fractions of its width and height — [left, top, width, height]; null when the model gave none. */
  box: [number, number, number, number] | null;
}

export interface RoomScan {
  id: string;
  status: RoomScanStatus;
  /** Where what's found goes: a room, or a box. */
  locationId: string | null;
  containerItemId: string | null;
  /** "Highland House › Garage", or the box's name. */
  placeName: string | null;
  photos: number;
  candidates: RoomScanCandidate[];
  error: string | null;
  by: string | null;
  createdAt: string;
  /** Once done: the items made from it. */
  items: { id: string; name: string }[];
}

export const roomScanCommit = z.object({
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        categoryId: z.string().min(1).nullable().optional(),
        quantity: z.number().int().min(1).max(10000).default(1),
      }),
    )
    .min(1)
    .max(200),
});
export type RoomScanCommit = z.input<typeof roomScanCommit>;

// ── The inbox: read before adding ───────────────────────────────────────────
/**
 * The inbox (server lib/inbox.ts): photos, a receipt or something shared, read by the AI before anything is made of
 * them. photos: one thing's photos; receipt: one receipt, invoice or order; shared: from another app's Share menu.
 */
export const inboxKinds = ["photos", "receipt", "shared"] as const;
export type InboxKind = (typeof inboxKinds)[number];

/** A new inbox entry: what it is and where a new thing from it goes (what the Add sheet was opened from). */
export const inboxCreate = z.object({
  kind: z.enum(inboxKinds),
  locationId: z.string().min(1).nullish(),
  containerItemId: z.string().min(1).nullish(),
  categoryId: z.string().min(1).nullish(),
  tags: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  /** A note typed with it (offline capture) and a shared link: they go onto the new thing. */
  note: z.string().trim().max(2000).nullish(),
  link: z.string().trim().url().max(2000).nullish(),
});
export type InboxCreate = z.input<typeof inboxCreate>;

/** Its files onto a thing already in Ferret. */
export const inboxOnto = z.object({ itemId: z.string().min(1) });

export interface InboxEntry {
  id: string;
  kind: InboxKind;
  /** reading: a file is still being read; ready: all read (or couldn't be); empty: no file yet. */
  status: "empty" | "reading" | "ready";
  /** Where a new thing goes: a room or a box, a category, tags. */
  into: { locationId: string | null; containerItemId: string | null; categoryId: string | null; tags: string[]; placeName: string | null };
  note: string | null;
  link: string | null;
  files: Attachment[];
  /** What the AI read, put together across its files (photos first): a new thing's fields, to correct before adding. */
  proposal: {
    name: string | null;
    brand: string | null;
    model: string | null;
    serialNumber: string | null;
    barcode: string | null;
    purchaseDate: string | null;
    purchasePriceCents: number | null;
    categoryId: string | null;
    description: string | null;
  };
  /** A receipt listing several products: its file (for GET /attachments/{id}/lines) and the products. */
  receipt: { attachmentId: string; lines: ReceiptLine[] } | null;
  /** Things already in Ferret it may be (the same barcode, model or name), to put its files on instead. */
  matches: { id: string; name: string; place: string | null }[];
  by: string | null;
  createdAt: string;
}

// ── Stock: scan to count ────────────────────────────────────────────────────
/** What scanning a code does to its item: open it, take some out, put some in, or ask. */
export const stockBehaviours = ["lookup", "use", "restock", "ask"] as const;
export type StockBehaviour = (typeof stockBehaviours)[number];
/**
 * The scanner's switch: each code as it's set up (auto), or the same for every scan this session. "add" is scanning
 * from + Add: a code something already has asks "you have this — add 1?" (`have`) rather than making a duplicate.
 */
export const scanModes = ["auto", "lookup", "use", "restock", "add"] as const;
export type ScanMode = (typeof scanModes)[number];

export const stockAdjust = z.object({
  delta: z
    .number()
    .int()
    .min(-10000)
    .max(10000)
    .refine((d) => d !== 0, "Must change the count"),
  note: z.string().trim().max(200).optional().nullable(),
});
export type StockAdjust = z.infer<typeof stockAdjust>;

export const stockRuleInput = z.object({
  /** A barcode as scanned, or a Ferret QR label (its code or its /l/ address). */
  code: z.string().trim().min(1).max(500),
  behaviour: z.enum(stockBehaviours),
  /** How many one scan takes out or puts in. */
  step: z.number().int().min(1).max(1000).default(1),
});
export type StockRuleInput = z.input<typeof stockRuleInput>;

export const scanInput = z.object({
  code: z.string().trim().min(1).max(500),
  mode: z.enum(scanModes).default("auto"),
  /** Which item, when the code is on several (from a "choose" answer). */
  itemId: z.string().min(1).optional(),
  /** A scan made offline (the phone's own id for it): sent again, it changes the count only once. */
  clientId: z.uuid().optional(),
});
export type ScanInput = z.input<typeof scanInput>;

export interface StockRule {
  id: string;
  /** As stored: 13-digit EAN, label:<CODE>, or as scanned. */
  code: string;
  /** For people: "Barcode 0012345678905", "QR label K7QM2X". */
  label: string;
  behaviour: StockBehaviour;
  step: number;
}

export interface StockMovement {
  id: string;
  delta: number;
  quantityAfter: number;
  reason: "scan" | "manual" | "edit" | "undo" | "maintenance";
  note: string | null;
  by: string | null;
  via: string;
  undone: boolean;
  at: string;
}

export interface StockSummary {
  quantity: number;
  rules: StockRule[];
  movements: StockMovement[];
}

/** An item a scan could mean. */
export interface ScanCandidate {
  id: string;
  name: string;
  place: string | null;
  quantity: number;
  /** Marked "Can't find it": scanning it is a good moment to say it's found. */
  missing?: true;
}

/** Something to buy: a tracked item that's run out, or is at or below what's kept. */
export interface ShoppingItem {
  id: string;
  name: string;
  place: string | null;
  quantity: number;
  /** "Keep at least", if set. */
  minQuantity: number | null;
  /** A suggestion: a restock barcode's pack size, else enough to be above the minimum (at least 1). */
  buy: number;
  /** Needed for maintenance coming up: "Replace furnace filter, due Nov 3". */
  forTask: string | null;
  /** Its first photo, for a thumbnail. */
  photoId: string | null;
  /** What one cost (the price paid, else its value) — the list's rough total. */
  unitCents: number | null;
  /** Its Amazon product, from its links (an imported order's "On Amazon") — to put it in the cart again. */
  amazon: { site: string; asin: string } | null;
  /** Without an Amazon product: a search on Amazon for its part/model number (else barcode, else name) — amazonSearchUrl. */
  amazonSearch: string | null;
  /** Still to get for a kit (a wanted thing with the kit's tag): the kit's name. Buying it makes it yours, in the kit. */
  forKit?: string | null;
}

export interface ShoppingList {
  items: ShoppingItem[];
  /** The list as plain text, to copy or share. */
  text: string;
}

/** What a scan did, or needs to know first. */
export type ScanResult =
  /** Open it (a look-up, or the code's set to). A QR label that isn't on an item opens its label page (#/l/CODE). */
  | { action: "open"; item?: ScanCandidate; label?: string }
  /** Its count changed: `applied` can be less than asked when there weren't enough left. */
  | { action: "adjusted"; item: ScanCandidate; delta: number; applied: number; movementId: string | null; repeat?: boolean }
  /** The code is on several items: which one? (the last chosen first) */
  | { action: "choose"; behaviour: StockBehaviour; step: number; items: ScanCandidate[] }
  /** Set to "ask": take some out, put some in, or open it. */
  | { action: "ask"; item: ScanCandidate; step: number }
  /**
   * Scanning to add (mode "add") a code you already have: add `step` to one of these (scan again with its `itemId` and
   * mode "restock"), or add it as a separate item. The last scanned first.
   */
  | { action: "have"; code: string; step: number; items: ScanCandidate[] }
  /** A HomeKit or Matter pairing code nobody's saved yet: which item is it for? */
  | { action: "pairing"; kind: "homekit" | "matter"; category: string | null }
  /** Nothing here has this code. */
  | { action: "unknown"; code: string };

// ── Smart-home pairing codes (HomeKit, Matter) ──────────────────────────────
export const pairingInput = z.object({
  /** X-HM://…, MT:…, or the code as printed (123-45-678 / 3497-011-2332). */
  code: z.string().trim().min(1).max(500),
  label: z.string().trim().max(80).optional().nullable(),
});
export type PairingInput = z.input<typeof pairingInput>;

/** A pairing code as listed: everything but the code itself (that's shown on request). */
export interface PairingCodeSummary {
  id: string;
  kind: "homekit" | "matter";
  label: string | null;
  category: string | null;
  /** The QR's text is kept: it can be shown as a QR again. */
  hasQr: boolean;
  addedAt: string;
}

/** A pairing code, shown. */
export interface PairingCodeRevealed {
  code: string;
  payload: string | null;
  details: Record<string, string | number>;
}

// ── Backups (the whole server's: the server admin — its first account — looks after them) ──
export interface BackupRun {
  startedAt: string;
  finishedAt: string | null;
  status: "running" | "ok" | "failed";
  /** Encrypted database copy, bytes. */
  dbBytes: number | null;
  /** Files the backup holds, and how many were new this time. */
  files: number | null;
  filesCopied: number | null;
  filesBytes: number | null;
  /** What the restore check found. */
  checked: string | null;
  error: string | null;
}

/** Hands the server admin (who looks after backups) to another account. */
export const serverAdminInput = z.object({ email: z.email().max(200) });

/** One nightly copy kept in the backup folder. */
export interface BackupSnapshot {
  name: string;
  createdAt: string;
  items: number;
  files: number;
  filesBytes: number;
}

/** Settings → Server: PUBLIC_URL, and whether it was set (unset: sign-ins work from any address Ferret is opened at, but links use this). */
export interface ServerAddress {
  set: boolean;
  publicUrl: string;
}

/** Settings → Server's keys: where each secret Ferret needs came from — never a secret itself (bar the push public key). */
export interface ServerSecrets {
  /** The data folder's secrets.json, where the ones Ferret made are kept. */
  file: string | null;
  secrets: { name: "FILES_KEY" | "AUTH_SECRET" | "VAPID_PUBLIC_KEY" | "VAPID_PRIVATE_KEY"; source: "settings" | "ferret" | "none" }[];
  /** The push public key browsers subscribe with (public by design), or null without push. */
  pushPublicKey: string | null;
}

export interface BackupStatus {
  /** False until BACKUP_DIR is set. */
  enabled: boolean;
  /** The backup folder, as the server sees it. */
  where: string | null;
  /** Hour of the day backups start (server time), and how many nightly copies are kept. */
  hour: number;
  keep: number;
  /** The newest run, and the newest that worked (often the same). */
  last: BackupRun | null;
  lastOk: BackupRun | null;
  /** Backups made outside this server instead (Deps.backupElsewhere): where, and its newest run. */
  elsewhere: { where: string; at: string | null; ok: boolean | null; detail: string | null } | null;
  /** FILES_KEY's fingerprint (household_key.kek_id; `cli.js key fingerprint`) — never the key itself. */
  keyId: string;
  /** The newest key file made with `cli.js key export`, and whether it holds the key in use now. */
  keyFile: { at: string; keyId: string; where: string; current: boolean } | null;
}

// ── API keys (for Claude via MCP, and scripts) ─────────────────────────────
export const apiKeyInput = z.object({
  name: z.string().trim().min(1).max(60),
  /** Can look things up and ask questions, but not change anything. */
  readOnly: z.boolean().default(false),
  /** Can add and change things, but not delete them, mark them gone or merge them (ignored when read-only). */
  noDelete: z.boolean().default(false),
  /** Omit (or null) for a key that never expires. */
  expiresInDays: z.number().int().min(1).max(365).optional().nullable(),
});
export type ApiKeyInput = z.infer<typeof apiKeyInput>;

/** A key as listed in Settings — never the key itself, only its first characters. */
export interface ApiKeySummary {
  id: string;
  name: string | null;
  /** e.g. "ferret_AbC" — enough to tell keys apart. */
  start: string | null;
  readOnly: boolean;
  /** Can change things but never delete them (never with readOnly). */
  noDelete: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

/** Returned once, when a key is made. */
export interface NewApiKey extends ApiKeySummary {
  key: string;
}

// ── Apps signed in with OAuth (claude.ai, ChatGPT… for /mcp) ─────────────────
/** What's picked on the "Connect an app" screen: the household the app gets, and whether it can change things. */
export const oauthConnectInput = z.object({
  /** The app being connected (the client_id in the screen's link): the choice is good for it only. */
  clientId: z.string().min(1).max(200),
  householdId: z.string().min(1),
  readOnly: z.boolean().default(false),
  /** Can add and change things, but not delete them (ignored when read-only). */
  noDelete: z.boolean().default(false),
});
export type OAuthConnectInput = z.infer<typeof oauthConnectInput>;

/** An app asking to connect, as the "Connect an app" screen shows it. */
export interface OAuthConnectRequest {
  /** What the app calls itself — its own claim, not checked by Ferret. */
  name: string;
  /** Where it sends people back after (the host of its redirect address), and its own website if it gave one. */
  redirectHost: string | null;
  uri: string | null;
  logoUri: string | null;
  /** The households this person is in; a viewer's can only be read-only. */
  households: { id: string; name: string; role: string }[];
  activeHouseholdId: string | null;
}

/** The phone app asking for a sign-in for its web screens: `to` is the screen to open (a hash route, `#/…`). */
export const appWebSessionInput = z.object({
  to: z
    .string()
    .max(500)
    .regex(/^#\/[\x21-\x7e]*$/)
    .optional(),
});
export type AppWebSessionInput = z.infer<typeof appWebSessionInput>;

/** Where the app's web view goes to sign in (once, within a minute), and when that sign-in will end. */
export interface AppWebSessionStart {
  url: string;
  expiresAt: string;
}

/** An app connected to this household with this person's account (Settings → Claude & API). */
export interface OAuthGrantSummary {
  id: string;
  name: string;
  redirectHost: string | null;
  readOnly: boolean;
  /** Can change things but never delete them (never with readOnly). */
  noDelete: boolean;
  createdAt: string;
  /** When it last got a fresh access token (about hourly while in use). */
  lastUsedAt: string | null;
}

// ── Notifications to other apps (ntfy, Pushover, Telegram… through Apprise) ──
/** An Apprise URL: `scheme://…`, e.g. ntfys://ntfy.sh/my-topic or pover://user@token. */
export const notificationChannelInput = z.object({
  name: z.string().trim().min(1).max(60),
  url: z
    .string()
    .trim()
    .max(2000)
    .regex(/^[a-z][a-z0-9+.-]*:\/\/\S+$/i, "Use an Apprise URL like ntfys://ntfy.sh/your-topic")
    .refine((url) => url.slice(0, url.indexOf("://")).toLowerCase() in NOTIFICATION_SERVICES, {
      message: "Ferret can send to ntfy, Pushover, Telegram, email, Discord, Slack, Home Assistant and a few more — not that kind of URL",
    }),
});
export type NotificationChannelInput = z.infer<typeof notificationChannelInput>;

/** A channel as listed in Settings — never its URL (it holds tokens), only the service it goes to. */
export interface NotificationChannel {
  id: string;
  name: string;
  /** The URL's scheme, e.g. "ntfys", "pover", "tgram". */
  service: string;
  createdAt: string;
  /** The last day a reminder went out. */
  lastNotifiedOn: string | null;
  /** Why the last send failed (cleared when one works). */
  lastError: string | null;
}

// ── Webhooks: events posted to another app (n8n, Home Assistant…) ───────────
/**
 * What a household's webhooks can be told about. Changes are sent as they happen; the rest (due, ending, closing,
 * found) once each, when they first need attention.
 */
export const WEBHOOK_EVENTS = [
  "item.created",
  "item.updated",
  "item.gone",
  "item.deleted",
  "item.moved",
  "items.imported",
  "stock.low",
  "stock.restocked",
  "task.due",
  "task.done",
  "task.overdue",
  "warranty.ending",
  "support.ending",
  "return.closing",
  "recall.found",
  "loan.started",
  "loan.returned",
  "loan.due",
  "kit.packed",
  "kit.unpacked",
  "book.finished",
  "library.synced",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/**
 * What a person can be told about right away (Settings → Notifications → Tell me right away; lib/alerts.ts): the
 * events a family cares about as they happen. Due dates and endings stay in the daily reminder.
 */
export const ALERT_EVENTS = [
  "stock.low",
  "stock.restocked",
  "recall.found",
  "item.created",
  "item.moved",
  "item.gone",
  "loan.started",
  "loan.returned",
  "task.done",
  "kit.packed",
  "kit.unpacked",
] as const satisfies readonly WebhookEvent[];
export type AlertEvent = (typeof ALERT_EVENTS)[number];

/** A person's "tell me right away" (only for this household): which events, maybe only about one place or tag. */
export const alertSettingInput = z.object({
  events: z.array(z.enum(ALERT_EVENTS)).max(ALERT_EVENTS.length),
  /** Only things in this place (or anywhere inside it); null = anywhere. */
  locationId: z.string().min(1).max(100).nullable().default(null),
  /** Only things with this tag; null = any. */
  tagId: z.string().min(1).max(100).nullable().default(null),
});
export type AlertSettingInput = z.input<typeof alertSettingInput>;
export interface AlertSetting {
  events: AlertEvent[];
  locationId: string | null;
  tagId: string | null;
  /** Where they'd hear: devices with push and channels (Apprise) — none means nothing would arrive. */
  devices: number;
  channels: number;
}

const webhookUrl = z.url({ protocol: /^https?$/, error: "Use a web address starting with https:// (or http://)" }).max(2000);

/** Headers Ferret sets itself, which a webhook's own header can't replace. */
const RESERVED_HEADERS = /^(host|content-type|content-length|user-agent|connection|transfer-encoding|expect|ferret-.*)$/i;

/**
 * One header of the receiver's own, sent with every delivery: for a receiver that wants a fixed header besides the
 * signature (n8n's Header Auth, a bearer token). Its value is kept encrypted and never shown again.
 */
export const webhookHeader = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{1,64}$/, "Use a header name of letters, digits and dashes")
    .refine((n) => !RESERVED_HEADERS.test(n), "Ferret sets that header itself — pick another name"),
  value: z
    .string()
    .trim()
    .min(1, "Give the header a value")
    .max(1000)
    .regex(/^[\x20-\x7e]+$/, "Use plain letters, digits and symbols in the header's value"),
});
export type WebhookHeader = z.infer<typeof webhookHeader>;

export const webhookInput = z.object({
  name: z.string().trim().min(1).max(60),
  url: webhookUrl,
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1, "Pick at least one event").max(WEBHOOK_EVENTS.length),
  /** null (on a change): stop sending it. */
  header: webhookHeader.nullable().optional(),
});
export type WebhookInput = z.infer<typeof webhookInput>;

/** Changes to a webhook. `paused`: stop sending for now (events while paused aren't kept); false also turns a webhook that was switched off by failures back on. */
export const webhookPatch = webhookInput.partial().extend({ paused: z.boolean().optional() });
export type WebhookPatch = z.infer<typeof webhookPatch>;

/** A webhook as Settings lists it — its address only as the host (the rest may hold a token). */
export interface WebhookSummary {
  id: string;
  name: string;
  /** Where it posts: the address's host (and port). */
  host: string;
  events: WebhookEvent[];
  /** Paused by a person. */
  paused: boolean;
  /** Switched off by Ferret after deliveries kept failing (`failures` in a row); Turn on again clears it. */
  disabledAt: string | null;
  failures: number;
  /** The newest delivery: when, and how it went. */
  lastDeliveryAt: string | null;
  lastStatus: number | null;
  lastError: string | null;
  /** A secret was rotated: the old one also signs until then. */
  previousSecretUntil: string | null;
  /** May post to the server's own network (set up by whoever runs this Ferret). */
  local: boolean;
  /** The name of its own header, when it sends one (the value is never shown). */
  headerName: string | null;
  createdAt: string;
}

/** Returned when a webhook is made and when its secret is rotated (and by Show secret). */
export interface WebhookSecret {
  secret: string;
}

export interface WebhookDelivery {
  id: string;
  /** The event's id: the same in every delivery of it, and in the `Ferret-Event-Id` header — receivers dedupe on it. */
  eventId: string;
  event: WebhookEvent | "ping";
  status: "pending" | "sent" | "failed";
  attempts: number;
  /** The receiver's HTTP status, if it answered. */
  responseStatus: number | null;
  error: string | null;
  createdAt: string;
  lastAttemptAt: string | null;
}

// ── Add from a web address ──────────────────────────────────────────────────
/** A photo or document for the server to download (public internet only). No kind: it goes by what arrives. */
export const downloadInput = z.object({
  url: z.url({ protocol: /^https?$/, error: "Use a web address starting with https:// (or http://)" }).max(2000),
  kind: z.enum(["photo", "document"]).optional(),
});
export type DownloadInput = z.infer<typeof downloadInput>;

/** A download that's waiting, or failed (a finished one is just an attachment). */
export interface PendingDownload {
  id: string;
  url: string;
  status: "pending" | "failed";
  error: string | null;
  createdAt: string;
}

// ── Recently deleted ────────────────────────────────────────────────────────
/** An item in "Recently deleted". */
export interface DeletedItem {
  id: string;
  name: string;
  brand: string | null;
  model: string | null;
  deletedAt: string;
  /** The day it goes for good (yyyy-mm-dd). */
  purgesOn: string;
  /** Who deleted it, when the activity log knows. */
  deletedBy: string | null;
  /** The first photo, for a thumbnail. */
  photoId: string | null;
}

// ── Security (Settings → Security) ─────────────────────────────────────────
/** A signed-in browser or device. */
export interface SessionSummary {
  id: string;
  /** The session making this request. */
  current: boolean;
  ipAddress: string | null;
  userAgent: string | null;
  signedInAt: string;
  lastActiveAt: string;
  expiresAt: string;
}

/** A finished sign-in, or a wrong password ("failed"). */
export interface SignInEntry {
  at: string;
  ipAddress: string | null;
  userAgent: string | null;
  method: "password" | "password+code" | "password+backup-code" | "sign-up" | "email-link" | "passkey" | "sso" | "trusted-header" | "failed";
}

export interface ApiError {
  error: { code: string; message: string; details?: unknown };
}

// ── Importing (a spreadsheet, Home Assistant) ───────────────────────────────
export const importSources = ["csv", "homeassistant", "ferret"] as const;
export type ImportSource = (typeof importSources)[number];

/** One thing to import. Places and categories are by name or path ("Main › Kitchen"); missing ones are made. */
export const importRow = z.object({
  name: z.string().trim().min(1).max(200),
  description: optionalText(5000),
  brand: optionalText(120),
  model: optionalText(120),
  serialNumber: optionalText(120),
  barcode: optionalText(64),
  quantity: z.number().int().min(0).max(100000).optional().nullable(),
  condition: z.enum(itemConditions).optional().nullable(),
  purchaseDate: z.iso.date().optional().nullable(),
  installedOn: z.iso.date().optional().nullable(),
  returnBy: z.iso.date().optional().nullable(),
  purchasePriceCents: cents,
  valueCents: cents,
  notes: optionalText(10000),
  /** A path in the chosen property: "Main › Kitchen", "Garage / Shelf 2", or just "Kitchen". */
  place: optionalText(400),
  /** Or a place that's already in Ferret. */
  locationId: z.string().min(1).max(64).optional().nullable(),
  category: optionalText(200),
  tags: z.array(tagName).max(30).optional(),
  links: z.array(itemLink).max(10).optional(),
  warrantyEnds: z.iso.date().optional().nullable(),
  soldOn: z.iso.date().optional().nullable(),
  soldCents: cents,
  /** Home Assistant's device id — so the same device isn't imported twice. */
  haDeviceId: z.string().min(1).max(64).optional().nullable(),
  /** What the file says this line is (draftRows: "amazon:<order>:<ASIN>:<n>") — a newer copy of the file skips it. */
  importKey: z.string().min(1).max(200).optional().nullable(),
  /** Home Assistant's area: the place made (or chosen) for it. Takes the place of `place`. */
  haAreaId: z.string().min(1).max(64).optional().nullable(),
});
export type ImportRow = z.infer<typeof importRow>;

/**
 * A place an import wants (Home Assistant's area): a new one by path in the request's property ("Main › Kitchen"), or
 * one that's already there (`locationId`). Either way it remembers the HA area (and the floor, on a path's first step).
 */
export const importPlace = z
  .object({
    path: optionalText(400),
    locationId: z.string().min(1).max(64).optional().nullable(),
    haAreaId: z.string().min(1).max(64).optional().nullable(),
    haFloorId: z.string().min(1).max(64).optional().nullable(),
  })
  .refine((p) => p.path || p.locationId, { message: "A place needs a path or a locationId" });
export type ImportPlace = z.infer<typeof importPlace>;

/** A file's lines (importKey) to check before importing: which are already in Ferret. */
export const importKnownInput = z.object({ keys: z.array(z.string().min(1).max(200)).max(5000) });
export type ImportKnownInput = z.infer<typeof importKnownInput>;

export const importInput = z.object({
  source: z.enum(importSources),
  /** The file's name, or "Home Assistant". */
  name: z.string().trim().min(1).max(200),
  /** Where new places go. */
  propertyId: z.string().min(1).optional().nullable(),
  /** Adding to an import already started (big files go in several requests). */
  batchId: z.string().min(1).optional().nullable(),
  /** Places to have, things or not (Home Assistant's rooms), before the rows. */
  places: z.array(importPlace).max(300).optional(),
  rows: z.array(importRow).max(100),
}).refine((i) => i.rows.length > 0 || (i.places?.length ?? 0) > 0, { message: "Nothing to import", path: ["rows"] });
export type ImportInput = z.infer<typeof importInput>;

export interface ImportResult {
  /** Empty when only places were made (no things, no import to undo). */
  batchId: string;
  created: number;
  /** Rows not imported: their index in `rows`, and why. */
  skipped: { index: number; reason: string }[];
  placesCreated: number;
  categoriesCreated: number;
}

/** An import, for "Recent imports" (and undoing one). */
export interface ImportBatchSummary {
  id: string;
  source: ImportSource;
  name: string;
  /** Things it added that are still here. */
  items: number;
  importedAt: string;
  by: string | null;
  undoneAt: string | null;
}

export const homeAssistantConnect = z.object({
  /** Where Home Assistant is: http://homeassistant.local:8123 */
  url: z.url({ protocol: /^https?$/, error: "Use Home Assistant's address, like http://homeassistant.local:8123" }).max(500),
  /** A long-lived access token (your HA profile → Security). Used for this one request, never stored. */
  token: z.string().trim().min(20).max(1000),
});
export type HomeAssistantConnect = z.infer<typeof homeAssistantConnect>;

/** A device in Home Assistant, tidied: duplicates (the same thing through two integrations) folded together. */
export interface HaDevice {
  id: string;
  name: string;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  areaId: string | null;
  /** Its integration ("Sonos", "UniFi Network"). */
  integration: string | null;
  /** Its own settings page, if HA knows one. */
  configurationUrl: string | null;
  /** Probably not a thing you own (a service, an app, a weather forecast, a bridge's copy of another device) — unticked. */
  virtual: boolean;
  /** Already in Ferret (imported before). */
  itemId: string | null;
  /** Other HA devices folded into this one. */
  alsoIds: string[];
  /** Imported before, and Home Assistant has changed it since: what Ferret has, and what HA says now. */
  changes: HaChange[];
}

/** What Home Assistant said about a device when it was last imported (`item.ha_snapshot`). */
export interface HaSnapshot {
  name: string;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  areaId: string | null;
}

export interface HaChange {
  field: "name" | "brand" | "model" | "serialNumber" | "area";
  /** In Ferret now (for the area: the place's path). */
  ferret: string | null;
  /** In Home Assistant now (for the area: its name). */
  ha: string | null;
}

export interface HaRegistryView {
  /** `propertyId`: where the floor's places are in Ferret (from an earlier import), if anywhere. */
  floors: { id: string; name: string; level: number | null; propertyId: string | null }[];
  /** `locationId`: the place made for it (or chosen) before. */
  areas: { id: string; name: string; floorId: string | null; locationId: string | null }[];
  devices: HaDevice[];
  /** Devices left out before showing them (disabled, services). */
  hidden: number;
  /** Things imported from Home Assistant whose device isn't there any more. */
  removed: { itemId: string; name: string }[];
}

/**
 * A re-import's changes: for each device, the fields to take from Home Assistant (an area → its place) and what HA
 * says now, remembered so the same change isn't offered again — sent for the ones left unticked too.
 */
export const homeAssistantApply = z.object({
  updates: z
    .array(
      z.object({
        itemId: z.string().min(1).max(64),
        name: z.string().trim().min(1).max(200).optional(),
        brand: optionalText(120),
        model: optionalText(120),
        serialNumber: optionalText(120),
        /** Move it to this area's place (it must have one). */
        haAreaId: z.string().min(1).max(64).optional(),
        snapshot: z.object({
          name: z.string().max(200),
          manufacturer: z.string().max(200).nullable(),
          model: z.string().max(200).nullable(),
          serialNumber: z.string().max(200).nullable(),
          areaId: z.string().max(64).nullable(),
        }),
      }),
    )
    .min(1)
    .max(300),
});
export type HomeAssistantApply = z.infer<typeof homeAssistantApply>;

// ── Item history ────────────────────────────────────────────────────────────
/** One thing that happened to an item: added, edited (what changed), moved, a photo, a warranty, maintenance, stock… */
/** A dated note on a thing: on its life's timeline at that day (lib/life.ts). */
export const itemNoteInput = z.object({
  on: z.iso.date().describe("The day it's about, yyyy-mm-dd (today, or earlier for something that happened then)"),
  text: z.string().trim().min(1).max(5000).describe('What to remember: "anode rod looked worn", "pilot light keeps going out"'),
});
export type ItemNoteInput = z.infer<typeof itemNoteInput>;
export const itemNotePatch = itemNoteInput.partial();
export type ItemNotePatch = z.infer<typeof itemNotePatch>;
export interface ItemNote {
  id: string;
  itemId: string;
  on: string;
  text: string;
}

/**
 * What a moment in a thing's life was (lib/life.ts). Past: bought, installed, added (only when neither is known),
 * photos, note, moved, warranty (started), warranty-ended, repair, maintenance (done), claim, claim-closed, lent,
 * lent-back, borrowed, borrowed-back, kept, gone, worn (reached its typical life). Upcoming: return-by, warranty-ends,
 * maintenance-due, replace (likely due — only its year is meant).
 */
export type ItemLifeKind =
  | "bought" | "installed" | "added" | "photos" | "note" | "moved" | "warranty" | "warranty-ended" | "repair" | "maintenance"
  | "claim" | "claim-closed" | "lent" | "lent-back" | "borrowed" | "borrowed-back" | "kept" | "gone" | "worn"
  | "return-by" | "warranty-ends" | "maintenance-due" | "replace";

export interface ItemLifeEvent {
  /** yyyy-mm-dd, in the household's time zone. */
  on: string;
  kind: ItemLifeKind;
  /** Still ahead (or overdue: `on` before today). */
  upcoming?: true;
  /** The household's own words: a note, a repair's work, a task's title, a warranty's provider, who has it, a move, a claim's problem. */
  text?: string;
  /** gone: sold, given…; claim-closed: approved, denied, resolved; worn/replace: the lifespan in years. */
  detail?: string;
  costCents?: number;
  /** Photos from then: that day's, a repair's, a done record's (newest few). */
  photoIds?: string[];
  /** A note's id (to change or remove it), a repair's or a task's. */
  noteId?: string;
  repairId?: string;
  taskId?: string;
}

/** A thing's life, oldest first, then what's ahead. */
export interface ItemLife {
  today: string;
  events: ItemLifeEvent[];
}

export interface ItemHistoryEntry {
  id: string;
  at: string;
  /** item.create, item.update, item.stock, attachment.create, warranty.create, claim.update, maintenance.done… */
  action: string;
  summary: string;
  by: string | null;
  /** "ferret": Ferret itself, in a background job (a recall check, AI fill-in) — nobody's hand. */
  via: "web" | "api" | "mcp" | "ferret";
  /** Brought in with it from a Ferret export (its own date; `by` is whoever it was there). */
  imported?: true;
}

// ── Share links (read-only, no account) ─────────────────────────────────────
export const shareKinds = ["report", "tag", "category"] as const;
export const shareInput = z
  .object({
    kind: z.enum(shareKinds),
    /** report: one property (else the whole household). */
    propertyId: z.string().min(1).max(64).optional().nullable(),
    tag: z.string().trim().min(1).max(40).optional().nullable(),
    categoryId: z.string().min(1).max(64).optional().nullable(),
    /** Who it's for ("State Farm claim"). */
    label: optionalText(80),
    days: z.union([z.literal(7), z.literal(30), z.literal(90)]),
    /** Photos, receipts and manuals open from the link too. */
    includeFiles: z.boolean().default(true),
  })
  .refine((s) => s.kind !== "tag" || s.tag, { message: "Which tag?", path: ["tag"] })
  .refine((s) => s.kind !== "category" || s.categoryId, { message: "Which category?", path: ["categoryId"] });
export type ShareInput = z.input<typeof shareInput>;

export interface ShareLinkSummary {
  id: string;
  kind: (typeof shareKinds)[number];
  /** What it shows: "Insurance report — Highland House", "Tag: Jewelry". */
  title: string;
  label: string | null;
  includeFiles: boolean;
  /** The link itself (it can be copied again). */
  url: string;
  createdAt: string;
  createdBy: string | null;
  expiresAt: string;
  revokedAt: string | null;
  /** Still opens: not expired, not turned off. */
  active: boolean;
  views: number;
  lastViewedAt: string | null;
}

export interface ShareViewEntry {
  at: string;
  ipAddress: string | null;
  userAgent: string | null;
}

/** What a share link shows (no account): the report's rows, and each item's files if they're shared. */
export interface SharedView {
  household: string;
  /** The household's currency (ISO 4217): what the amounts are in. */
  currency: string;
  title: string;
  label: string | null;
  sharedBy: string | null;
  expiresAt: string;
  generatedAt: string;
  includeFiles: boolean;
  properties: Pick<PlacesTree["properties"][number], "name" | "type" | "details">[];
  rows: ExportRow[];
  /** Item id → its photos and documents (only with includeFiles). */
  files: Record<string, { id: string; kind: "photo" | "document"; filename: string; contentType: string }[]>;
}

// ── Lending ─────────────────────────────────────────────────────────────────
export const loanDirections = ["lent", "borrowed"] as const;
export type LoanDirection = (typeof loanDirections)[number];
export const remindEvery = ["week", "2weeks", "month"] as const;
export const loanInput = z.object({
  direction: z.enum(loanDirections).describe("lent: the household's thing is with someone else; borrowed: someone else's thing is here"),
  person: z.string().trim().min(1).max(80).describe("Who has it (lent) or whose it is (borrowed)"),
  email: z.email().max(320).optional().nullable().describe("Lent: the borrower's email, for reminders"),
  since: z.iso.date().optional().nullable().describe("When it went (or came), yyyy-mm-dd; today if left out"),
  dueOn: z.iso.date().optional().nullable().describe("When it's due back, yyyy-mm-dd"),
  note: optionalText(1000).describe("Anything worth remembering about the loan"),
  remindEvery: z.enum(remindEvery).optional().nullable().describe("Lent, with an email: remind the borrower this often"),
});
export type LoanInput = z.infer<typeof loanInput>;
export const loanPatch = loanInput.omit({ direction: true }).partial();
export type LoanPatch = z.infer<typeof loanPatch>;

export interface LoanSummary {
  id: string;
  itemId: string;
  itemName: string;
  direction: LoanDirection;
  person: string;
  email: string | null;
  since: string;
  dueOn: string | null;
  note: string | null;
  remindEvery: (typeof remindEvery)[number] | null;
  lastRemindedOn: string | null;
  /** The borrower said (from the email's link) it's back. */
  borrowerReturnedAt: string | null;
  /** The borrower asked for no more reminders. */
  remindersStoppedAt: string | null;
  returnedOn: string | null;
  /** Borrowed, and kept: given to the household or bought ("It's ours now"), not given back. */
  kept: boolean;
  overdue: boolean;
}

/** "It's ours now": a borrowed thing was given to the household, or bought from its owner. */
export const loanKeep = z.object({
  on: z.iso.date().optional().nullable().describe("The day it became the household's, yyyy-mm-dd; today if left out"),
  priceCents: z.number().int().min(0).optional().nullable().describe("What was paid for it, in cents (bought from its owner); left out if it was a gift"),
});
export type LoanKeep = z.infer<typeof loanKeep>;

/** The borrower's page (from a reminder email): no account, only what the email said. */
export interface BorrowerView {
  person: string;
  owner: string;
  itemName: string;
  since: string;
  dueOn: string | null;
  returned: boolean;
  reportedBack: boolean;
  stopped: boolean;
}

// ── Recalls ─────────────────────────────────────────────────────────────────
/** A recall that matches one of your things. */
export interface ItemRecall {
  id: string;
  itemId: string;
  itemName: string;
  /** barcode / model: the same product; possible: the same maker and kind of thing — check the model. */
  match: "barcode" | "model" | "possible";
  status: "open" | "dismissed" | "done";
  foundAt: string;
  recall: {
    id: string;
    title: string;
    recalledOn: string;
    url: string | null;
    description: string | null;
    hazard: string | null;
    remedy: string | null;
    contact: string | null;
    imageUrl: string | null;
  };
}

// ── Insurance coverage ──────────────────────────────────────────────────────
export const coverageScopes = ["all", "category", "tag"] as const;
export const coverageInput = z
  .object({
    /** "Personal property (Coverage C)", "Jewelry & watches"… */
    label: z.string().trim().min(1).max(80).describe('The policy line: "Personal property (Coverage C)", "Jewelry & watches"'),
    limitCents: z.number().int().min(0).max(1_000_000_000_00).describe("What the policy pays at most, in cents"),
    scope: z.enum(coverageScopes).describe("What it covers: all (everything), category (categoryId) or tag (tag)"),
    /** Only this property's things (else everywhere). */
    propertyId: z.string().min(1).max(64).optional().nullable().describe("Only this property's things, from list_locations; left out: every property"),
    categoryId: z.string().min(1).max(64).optional().nullable().describe("With scope category: the category, from list_categories (its subcategories count too)"),
    tag: z.string().trim().min(1).max(40).optional().nullable().describe("With scope tag: the tag's name"),
    note: optionalText(500).describe("Anything worth keeping: the policy number, a rider"),
  })
  .refine((c) => c.scope !== "category" || c.categoryId, { message: "Which category?", path: ["categoryId"] })
  .refine((c) => c.scope !== "tag" || c.tag, { message: "Which tag?", path: ["tag"] });
export type CoverageInput = z.infer<typeof coverageInput>;

/** A limit, and what the inventory says the things it covers are worth. */
export interface CoverageCheck {
  id: string;
  label: string;
  limitCents: number;
  scope: (typeof coverageScopes)[number];
  propertyId: string | null;
  propertyName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  tag: string | null;
  note: string | null;
  /** Value (else price paid) × quantity of the things it covers. */
  valueCents: number;
  items: number;
  /** Things it covers with no value or price: the total may be low. */
  unvalued: number;
  /** How much more they're worth than the limit (0 when covered). */
  shortCents: number;
}

// ── Weekly summary ──────────────────────────────────────────────────────────
/** The language Ferret writes to you in (emails, push): a code the app offers, or null for English. */
export const languageInput = z.object({
  language: z
    .string()
    .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/)
    .nullable(),
});
export type LanguageInput = z.infer<typeof languageInput>;

export const weeklyDigestInput = z.object({
  /** 0 = Sunday … 6 = Saturday; null = no weekly summary. */
  day: z.number().int().min(0).max(6).nullable(),
  /** Also to the account's email (when the server can send email). */
  email: z.boolean().default(false),
});
export type WeeklyDigestInput = z.input<typeof weeklyDigestInput>;
export interface WeeklyDigestSetting {
  day: number | null;
  email: boolean;
  /** The server can send email (MAIL_URL). */
  canEmail: boolean;
  lastSentOn: string | null;
}

/** Repair guide links (iFixit) for Settings → Server. */
export interface RepairGuideStatus {
  available: boolean;
  enabled: boolean;
  /** The end of the saved iFixit API key ("…abcd"), or null: nothing is asked without one. */
  key: string | null;
  /** Brands + models asked about, and those with a sure match. */
  asked: number;
  found: number;
}

/** Book look-ups (Open Library, by ISBN) for Settings → Server. */
export interface BookLookupStatus {
  available: boolean;
  enabled: boolean;
  /** Books kept in the shared barcode book. */
  books: number;
  /** Google Books, asked with Open Library: on with a key (its last four characters shown). */
  google: { available: boolean; hint: string | null };
}

/** Hardcover, a book source asked with the others once a Hardcover account is connected (a code entered on hardcover.app). */
export interface HardcoverStatus {
  available: boolean;
  connected: boolean;
  /** Hardcover stopped taking the connection on this day (ISO): connect again. */
  lostAt: string | null;
  /** A sign-in waiting for its code to be entered on hardcover.app. */
  pending: { userCode: string; verificationUri: string; verificationUriComplete: string | null; expiresAt: string; interval: number } | null;
  /** The last check of a waiting sign-in, when it ended without connecting. */
  ended?: "denied" | "expired";
}

/** One price for a card in one finish, from a marketplace (TCGplayer in USD, Cardmarket in EUR). */
export interface CardPrice {
  /** "Normal", "Holofoil", "Reverse holofoil", "Foil"… */
  finish: string;
  /** ISO 4217. A catalog's own prices are USD or EUR; a price offered as a value is in the household's currency. */
  currency: string;
  cents: number;
  source: string;
  /** Converted with the day's exchange rate: the marketplace's own price. */
  original?: { cents: number; currency: string };
}

/** The day's exchange rates (the European Central Bank's, via Frankfurter): units of each currency per one `base`. */
export interface ExchangeRates {
  base: string;
  /** yyyy-mm-dd: the day the bank published them. */
  date: string;
  rates: Record<string, number>;
}

/** Exchange rates for Settings → Server. */
export interface ExchangeRateStatus {
  available: boolean;
  enabled: boolean;
  date: string | null;
}

/** A card from its game's catalog. */
export interface CardInfo {
  game: CardGame;
  id: string;
  name: string;
  set: string;
  /** The set's code, e.g. "sv01", "MKM". */
  setCode: string;
  /** As printed, e.g. "025" (of the set's `setTotal`). */
  number: string;
  setTotal?: number | null;
  rarity?: string | null;
  /** The card's picture: small for lists, large to keep as a photo. */
  image?: string | null;
  imageLarge?: string | null;
  /** The finishes it was printed in, e.g. ["Normal", "Reverse holofoil"]. */
  finishes: string[];
  prices: CardPrice[];
  /** Its page on the catalog's site. */
  url?: string | null;
  released?: string | null;
}

/** What the vision model read off a photo of a card. */
export interface CardRead {
  game: CardGame | null;
  name: string | null;
  number: string | null;
  setTotal: string | null;
  setCode: string | null;
}

/** A card photo being read (a job the browser polls), and the catalog's cards that match. */
export interface CardReadStatus {
  id: string;
  status: "pending" | "done" | "failed";
  read?: CardRead | null;
  candidates?: CardInfo[];
  error?: string | null;
}

/** Trading card look-ups for Settings → Server. */
export interface CardLookupStatus {
  available: boolean;
  enabled: boolean;
  /** Cards kept in the server's shared card book. */
  cards: number;
}

/** A thing that's a trading card, next to the card's price today (Update values). */
export interface CardValue {
  itemId: string;
  name: string;
  valueCents: number | null;
  price: CardPrice | null;
}

/** Open Food Facts look-ups (groceries, household goods, toiletries) for Settings → Server. */
export interface OpenFactsStatus {
  available: boolean;
  enabled: boolean;
  /** Products found and kept in the shared barcode book. */
  products: number;
}

/** A device whose software support ends on a date (endoflife.date), tracked on a thing. */
export interface ItemSupport {
  /** endoflife.date's product ("pixel") and release ("6pro"). */
  product: string;
  release: string;
  /** "Google Pixel 6 Pro". */
  label: string;
  /** When security updates stop (yyyy-mm-dd), or null when not announced. */
  eolFrom: string | null;
}

/** A device's support from endoflife.date, for a thing's page. */
export interface SupportInfo extends ItemSupport {
  releaseDate: string | null;
  /** It no longer gets updates. */
  ended: boolean;
  url: string;
}

/** A thing's software support: tracked, a match to confirm, or nothing known. */
export interface ItemSupportStatus {
  status: "off" | "pending" | "tracked" | "suggested" | "none";
  support?: SupportInfo | null;
}

/** Device support look-ups (endoflife.date) for Settings → Server. */
export interface SupportLookupStatus {
  available: boolean;
  enabled: boolean;
  /** Device models known, and things tracked across the server. */
  devices: number;
  tracked: number;
}

/** One of a coin's issues: a year (and mint, or a special issue). */
export interface CoinIssue {
  id: string;
  year?: number | null;
  /** As Numista writes it: "1965", "1965 D", "1976 S (Proof)". */
  label: string;
  mintage?: number | null;
}

/** A LEGO set, coin or comic from its collector catalog. Only the fields of its kind are there. */
export interface CollectibleInfo {
  kind: CollectibleKind;
  id: string;
  name: string;
  year?: number | null;
  /** A coin minted over several years: the last. */
  yearTo?: number | null;
  /** Small for lists, large to keep as a photo; a coin's back. */
  image?: string | null;
  imageLarge?: string | null;
  imageBack?: string | null;
  /** Who a picture is by, when the catalog says (Numista's photographers). */
  pictureBy?: string | null;
  /** Its page on the catalog's site. */
  url?: string | null;
  // LEGO
  setNumber?: string | null;
  theme?: string | null;
  pieces?: number | null;
  // Coins
  issuer?: string | null;
  denomination?: string | null;
  composition?: string | null;
  diameterMm?: number | null;
  /** "Standard circulation coins", "Circulating commemorative coins"… */
  coinType?: string | null;
  /** Only when asked for one coin. */
  issues?: CoinIssue[];
  // Comics
  series?: string | null;
  issueNumber?: string | null;
  publisher?: string | null;
  coverDate?: string | null;
  /** The issue's own title ("Venom"). */
  title?: string | null;
  // Films and shows
  mediaType?: "movie" | "tv" | null;
  /** A film's length, or a show's episodes'. */
  runtimeMin?: number | null;
  genres?: string[];
  /** A film's first production company, a show's network. */
  studio?: string | null;
  seasonCount?: number | null;
  /** Only when asked for one show. */
  seasons?: { number: number; name: string; year?: number | null; image?: string | null; imageLarge?: string | null; episodes?: number | null }[];
  // Video games (publisher and genres as above)
  platforms?: string[];
  // Records (title and genres as above)
  artist?: string | null;
  /** The label and catalogue number: "DGC DGCD-24425". */
  label?: string | null;
  country?: string | null;
  /** "CD Album Reissue", "2×Vinyl LP Album". */
  formatText?: string | null;
  // Books (title above is the subtitle; publisher, year as above)
  author?: string | null;
  pages?: number | null;
  editions?: number | null;
}

/** A price in the currency asked for: a coin's in one grade, a record's in one condition, or the lowest a record is for sale at now. */
export interface CollectiblePrice {
  grade?: CoinGrade;
  condition?: string;
  lowest?: boolean;
  /** With `lowest`: how many are for sale. */
  forSale?: number | null;
  cents: number;
  currency: string;
  source: string;
}

/** A coin's issuer (a country, mostly), to search coins by. */
export interface CoinIssuer {
  code: string;
  name: string;
  /** For a part of one ("United States" for its states' quarters). */
  parent?: string | null;
}

export const collectibleSearch = z.object({
  kind: z.enum(collectibleKinds),
  /** Words to look for; may be empty for coins when an issuer is given. */
  q: z.string().trim().max(200).default(""),
  /** Coins: the issuer's code (from /collectibles/issuers). */
  issuer: z.string().trim().max(80).optional(),
  /** Coins: minted in this year. */
  year: z.coerce.number().int().min(-1000).max(3000).optional(),
});
export type CollectibleSearch = z.infer<typeof collectibleSearch>;

/** What the vision model read off a photo of a LEGO box, coin or comic — the words to search by. */
export interface CollectibleRead {
  kind: CollectibleKind;
  /** "75192", "Washington quarter", "Amazing Spider-Man 300". */
  query: string | null;
  issuer?: string | null;
  year?: number | null;
  /** A film or show: the format on the case ("Blu-ray"), and a show's season; a game: the platform on its case. */
  format?: string | null;
  season?: number | null;
}

/** A photo being read (a job the browser polls), and the catalog's matches. */
export interface CollectibleReadStatus {
  id: string;
  status: "pending" | "done" | "failed";
  read?: CollectibleRead | null;
  candidates?: CollectibleInfo[];
  error?: string | null;
}

/** Collector catalogs for Settings → Server: which have a key (the last four characters shown), and how much is kept. */
export interface CollectibleCatalogStatus {
  kind: CollectibleKind;
  /** This server can use the catalog at all (it has the adapter). */
  available: boolean;
  /** A key is saved: the catalog is on. */
  on: boolean;
  /** "…b7e2". */
  hint: string | null;
  /** Needs no key: on with a switch of its own (books by title: Book look-ups). */
  keyless?: boolean;
  /** Sets, coins or comics kept in the server's shared book. */
  kept: number;
}

export const collectibleKeyInput = z.object({ key: z.string().trim().min(8).max(2000).nullable() });

/** A coin or record thing next to its price today (Update values). */
export interface CollectibleValue {
  itemId: string;
  name: string;
  valueCents: number | null;
  price: CollectiblePrice | null;
}

/** An ENERGY STAR certified product matching a thing: its energy use and how it compares. */
export interface EnergyStarMatch {
  /** "Refrigerator", "Clothes washer"… */
  kind: string;
  brand: string;
  model: string;
  /** "Top Freezer", "Front Load"… */
  type: string | null;
  kwhPerYear: number | null;
  /** What the US federal standard allows a year, when given. */
  federalKwhPerYear: number | null;
  /** How much less energy than the federal standard, in percent, when given. */
  percentBetter: number | null;
  /** A furnace's efficiency (AFUE, percent). */
  afue: number | null;
  /** Among the year's most efficient. */
  mostEfficient: boolean;
  /** Its page in ENERGY STAR's product finder. */
  url: string;
}

/** A thing's ENERGY STAR entry (Settings → Server switches look-ups on): being looked up, none, or what matched. */
export interface ItemEnergy {
  status: "off" | "none" | "pending" | "found";
  matches?: EnergyStarMatch[];
  /** What the first match's kWh cost a year at the average home rate (the US EIA's): for its property's state, else the US's. */
  cost?: { cents: number; currency: string; centsPerKwh: number; state: string | null; year: number } | null;
}

/** ENERGY STAR look-ups for Settings → Server. */
export interface EnergyStarStatus {
  available: boolean;
  enabled: boolean;
  /** Brands and models (or barcodes) looked up and kept. */
  kept: number;
  /** The US EIA's electricity prices: on with its key (the last four characters shown). */
  electricity: { available: boolean; hint: string | null; year: number | null };
}

/** A vehicle's EPA fuel economy, confirmed by a person (lib/fuel-economy.ts): which fueleconomy.gov entry, for the VIN's make, model and year. */
export interface ItemFuelEconomy {
  /** The make/model/year it was chosen for ("2003|honda|accord") — a new VIN asks again. */
  key: string;
  /** fueleconomy.gov's vehicle id; null: "none of these" (nothing offered again for that key). */
  id: string | null;
  label: string | null;
}

/** One of fueleconomy.gov's entries for a make, model and year: a transmission and engine ("Auto 5-spd, 4 cyl, 2.4 L"). */
export interface FuelEconomyOption {
  id: string;
  /** EPA's model name ("Accord", "F150 Pickup 4WD"). */
  model: string;
  /** Transmission and engine. */
  text: string;
  /** Its engine matches the VIN's (cylinders and size). */
  likely: boolean;
}

/** An EPA fuel economy entry. Miles per gallon (an electric car's: MPGe); kWh per 100 miles for electricity. */
export interface FuelEconomyVehicle {
  id: string;
  year: number;
  make: string;
  model: string;
  text: string;
  /** EPA's main fuel: "Regular Gasoline", "Premium Gasoline", "Diesel", "Electricity", "E85"… */
  fuel: string;
  /** "EV", "Hybrid", "Plug-in Hybrid", "FFV", "Diesel"… or null. */
  kind: string | null;
  city: number;
  highway: number;
  combined: number;
  /** Electricity used, combined (electric cars and plug-ins). */
  kwhPer100Miles: number | null;
  /** An electric car's range. */
  rangeMiles: number | null;
  /** EPA's own estimate of a year's fuel (15,000 miles, 55% city), at its current US prices, in US cents. */
  epaYearCents: number | null;
  url: string;
}

/** A vehicle's fuel economy for its page: off, nothing to go on, being looked up, which one to confirm, or found. */
export interface ItemFuelEconomyStatus {
  status: "off" | "none" | "pending" | "choose" | "found";
  options?: FuelEconomyOption[];
  vehicle?: FuelEconomyVehicle;
  /** A year's fuel (15,000 miles, 55% city): at the state's (or the US's) price this week, or EPA's own estimate. */
  cost?: {
    cents: number;
    currency: string;
    /** "state" / "region": the EIA's weekly price there; "us": the EIA's US average; "epa": EPA's estimate at US prices. */
    source: "state" | "region" | "us" | "epa";
    /** The price used, in US cents per gallon (or per kWh for electricity); null for EPA's estimate. */
    unitCents: number | null;
    unit: "gallon" | "kWh" | null;
    /** Its two letters, when priced at a state's or its region's price. */
    state: string | null;
    /** The week (yyyy-mm-dd) or year the price is from. */
    asOf: string | null;
    miles: number;
  } | null;
}

/** Fuel economy look-ups for Settings → Server. */
export interface FuelEconomyStatus {
  available: boolean;
  enabled: boolean;
  /** Vehicles with a confirmed entry. */
  vehicles: number;
  /** The EIA's weekly fuel prices (with the same key as electricity prices): the week they're from. */
  prices: { available: boolean; hint: string | null; week: string | null };
}

/** Free space on the disks Ferret writes to (Settings → Server, the server check, the admin's bell). */
export interface DiskSpaceEntry {
  /** What's on that disk: the database, uploaded files, backups (one entry when they share a disk). */
  holds: ("database" | "files" | "backups")[];
  freeBytes: number;
  totalBytes: number;
  /** Free space under what Ferret warns at (10% of the disk, at least 1 GB and at most 10 GB). */
  low: boolean;
  /** Under half that. */
  critical: boolean;
}

/** New versions of Ferret (Settings → Server, the admin's bell): off until switched on. */
export interface UpdateStatus {
  /** This server can check (a server of its own — not hosted or the demo). */
  available: boolean;
  enabled: boolean;
  /** The running version ("2026.11.24", or "dev"). */
  current: string;
  /** The newest release seen, when checked. */
  latest: { version: string; name: string; notes: string; url: string; publishedAt: string; checkedAt: string } | null;
  /** The newest release is newer than this one. */
  newer: boolean;
}

/** A bike reported stolen on Bike Index. */
export interface StolenBikeReport {
  id: string;
  serial: string;
  maker: string | null;
  model: string | null;
  year: number | null;
  /** yyyy-mm-dd. */
  stolenOn: string | null;
  location: string | null;
  url: string;
}

/** A bike's Bike Index card: off (not a bike, or look-ups off), no serial, being checked, clear, or reported stolen. */
export interface ItemBikeIndex {
  status: "off" | "none" | "pending" | "clear" | "stolen";
  reports?: StolenBikeReport[];
}

/** Bike Index look-ups for Settings → Server. */
export interface BikeIndexStatus {
  available: boolean;
  enabled: boolean;
  /** Serial numbers checked and kept. */
  checked: number;
}

/** A listing on eBay now (its Browse API): what's shown on a thing's "On eBay now" card — never who's selling it. */
export interface MarketListing {
  title: string;
  /** The asking price (an auction's current bid), ×100 in `currency` — the marketplace's, not necessarily the household's. */
  priceCents: number;
  currency: string;
  /** Postage to the marketplace's country: 0 = free, null = not said. */
  shippingCents: number | null;
  /** eBay's words: "New", "Used", "For parts or not working"… */
  condition: string | null;
  buyingOption: "auction" | "fixed";
  bids: number | null;
  /** When an auction ends (ISO). */
  endsAt: string | null;
  imageUrl: string | null;
  url: string;
}

/**
 * A thing's "On eBay now" card: off (no eBay key on the server), none (nothing to search for — no barcode, brand and
 * model), ready (something to search for, not asked yet — `?ask=false`), unavailable (eBay didn't answer), or found
 * (listings may be empty).
 */
export interface ItemMarketListings {
  status: "off" | "none" | "ready" | "unavailable" | "found";
  /** What was searched: the barcode, or the words. */
  by?: "barcode" | "words";
  query?: string;
  /** eBay's marketplace ("EBAY_US"). */
  marketplace?: string;
  /** How many listings eBay has for it. */
  total?: number;
  listings?: MarketListing[];
  /** The lowest and highest asking prices among the closest matches (up to 20), in the listings' currency. */
  range?: { lowCents: number; highCents: number; currency: string; of: number } | null;
  /** The same search on eBay's site. */
  searchUrl?: string;
  /** When eBay was asked (ISO): answers are reused for up to an hour. */
  checkedAt?: string;
  /** Their own eBay listing of it (a link marked `selling`), looked up by its item number; left out of `listings`. */
  own?: OwnMarketListing;
}

/**
 * Someone's own eBay listing: listed (with what eBay shows — `listing` is missing for a listing with variations), gone
 * (eBay no longer has it: sold, ended, or a mistyped link), or unavailable (eBay didn't answer).
 */
export interface OwnMarketListing {
  url: string;
  status: "listed" | "gone" | "unavailable";
  listing?: MarketListing;
  checkedAt?: string;
}

/** eBay listings for Settings → Server: on with the server admin's keys (the last four characters shown). */
export interface MarketListingsStatus {
  available: boolean;
  hint: string | null;
}

/** What a grading service says about a certificate. */
export interface GradedInfo {
  by: GradingService;
  cert: string;
  /** "1916 STANDING 25C Type 1, FH", "2016 Pokemon XY Evolutions Charizard Holo". */
  name: string;
  year?: number | null;
  /** "MS65FH", "GEM MT 10". */
  grade: string;
  /** How many the service has graded the same, and higher. */
  population?: number | null;
  popHigher?: number | null;
  /** PCGS's price guide for this coin in this grade, in US cents. */
  priceCents?: number | null;
  image?: string | null;
  url?: string | null;
}

/** A graded thing's card: its certificate, what the service says, and the price in the household's currency. */
export interface ItemGradedInfo {
  graded: ItemGraded | null;
  info: GradedInfo | null;
  /** The price guide's value in the household's currency (converted from dollars with the day's rates). */
  price?: { cents: number; currency: string; original?: { cents: number; currency: string } } | null;
}

/** Grading services for Settings → Server: which have a key. */
export interface GradingStatus {
  by: GradingService;
  available: boolean;
  hint: string | null;
}

/** Music look-ups (MusicBrainz, for "Scan music") for Settings → Server. */
export interface MusicLookupStatus {
  available: boolean;
  enabled: boolean;
  /** Records found and kept in the shared barcode book. */
  releases: number;
}

/** Search by meaning's index for Settings → Server: which models made it, and how far a re-index has got. */
export interface SearchIndexStatus {
  /** Search by meaning is on (an embedding model and a vector store). */
  available: boolean;
  /** The embedding model and the store, as the server names them (null when it can't). */
  model: string | null;
  store: string | null;
  /** Things on this server (not deleted), and how many of them are embedded as they are now. */
  things: number;
  indexed: number;
  /** When everything began being embedded again (a new model or store, or Re-index everything), while it's under way. */
  reindexingSince: string | null;
  /** What made the index before, while a re-index after a change is under way. */
  previous: { model: string | null; store: string | null } | null;
}

/** Vehicle look-ups (NHTSA: VINs decoded, vehicle recalls) for Settings → Server. */
export interface VehicleLookupStatus {
  available: boolean;
  enabled: boolean;
  /** Things with a decoded VIN, on this server. */
  vehicles: number;
  /** Vehicle recalls kept. */
  recalls: number;
}

export interface RecallStatus {
  /** This server can reach a recall list at all. */
  available: boolean;
  enabled: boolean;
  /** Brands asked about, and the CPSC's recalls kept. */
  brands: number;
  recalls: number;
  /** The FDA's food and medicine recalls naming a barcode, kept (null: this server doesn't fetch them). */
  fda?: number | null;
  lastCheckedAt: string | null;
}

/** A failed call to a service Ferret depends on (Settings → Server, the server admin only). */
export interface ServiceErrorEntry {
  id: string;
  /** The port: ai, chat, documents, vectors, reranker, notifier, push, products, maps, recalls. */
  service: string;
  serviceName: string;
  operation: string;
  message: string;
  count: number;
  firstAt: string;
  lastAt: string;
  /** The latest one's details (lib/service-errors.ts FailureRecord), if it was recorded with them. */
  detail: Record<string, unknown> | null;
  /** All of it as plain text, to paste into a bug report or a chat with Claude. */
  triage: string;
}

// ── Bulk changes (the table view) ───────────────────────────────────────────
export const itemsBulk = z.discriminatedUnion("action", [
  z.object({ action: z.literal("move"), ids: z.array(z.string().min(1)).min(1).max(200), locationId: z.string().min(1).nullable() }),
  z.object({ action: z.literal("category"), ids: z.array(z.string().min(1)).min(1).max(200), categoryId: z.string().min(1).nullable() }),
  z.object({ action: z.literal("tag"), ids: z.array(z.string().min(1)).min(1).max(200), tag: tagName }),
  z.object({ action: z.literal("untag"), ids: z.array(z.string().min(1)).min(1).max(200), tag: tagName }),
  z.object({ action: z.literal("delete"), ids: z.array(z.string().min(1)).min(1).max(200) }),
  /** Queue the AI for their photos and documents that haven't been read (never, or it failed). */
  z.object({ action: z.literal("analyze"), ids: z.array(z.string().min(1)).min(1).max(200) }),
]);
export type ItemsBulk = z.infer<typeof itemsBulk>;
export interface ItemsBulkResult {
  done: number;
  failed: { id: string; reason: string }[];
  /** analyze: how many photos and documents were queued (things with nothing unread count as done, with none). */
  queued?: number;
}

// ── Household settings ──────────────────────────────────────────────────────
/** A household's settings (Settings → Household). */
export interface HouseholdSettings {
  /** Where the household is (IANA, e.g. America/Denver): what "today" is, and when reminders go out. Null: not chosen. */
  timeZone: string | null;
  /** What "today" follows while it isn't chosen: the server's own zone. */
  serverTimeZone: string;
  /** Its money (ISO 4217, e.g. EUR) — how amounts are written everywhere. USD until chosen. */
  currency: string;
  /** The Amazon it buys from (Search Amazon): its choice, else worked out from its zone and currency. */
  amazonSite: string;
  /** Its own choice of Amazon, or null (worked out). */
  amazonSiteChosen: string | null;
  /** Which kinds of AI results fill in by themselves here (each: the household's choice, else the server's default). */
  aiFill: Record<AiFillKind, boolean>;
  /** The server's defaults, for kinds the household hasn't chosen (Settings → Server). */
  aiFillDefaults: Record<AiFillKind, boolean>;
  /** Kinds the household chose itself (the rest follow the server). */
  aiFillChosen: AiFillKind[];
  /** "Do it for us": what Ferret does by itself after a change here. */
  automations: HouseholdAutomations;
}

/** Settings → Household's invitations: whether this server emails them, and when each pending one went out. */
export interface InvitationEmails {
  /** False: Ferret can't send email here — the link has to be sent by hand. */
  email: boolean;
  data: { id: string; queuedAt: string; sentAt: string | null; error: string | null }[];
}

// ── Plan & usage ────────────────────────────────────────────────────────────
/** What a household's plan allows; null = no limit (the server's lib/plan.ts). */
export interface PlanLimits {
  items: number | null;
  fileBytes: number | null;
  members: number | null;
  ai: boolean;
  aiActions: number | null;
  barcodeLookups: number | null;
  /** API keys — scripts and Claude (MCP). Off: no new keys, and existing ones pause until it's on again. */
  apiKeys: boolean;
  /** Share links (no account needed). Off: no new links, and existing ones pause. */
  shareLinks: boolean;
  /** Calendar feeds of due maintenance. Off: no new feeds, and existing ones pause. */
  calendarFeeds: boolean;
}

/** Used, and the limit (null: none). */
export interface PlanMeter {
  used: number;
  limit: number | null;
}

/**
 * Settings → Household → Delete household: its name, typed, to confirm — and the password when, being the person's
 * only household, their account goes with it.
 */
export const householdDeleteInput = z.object({ confirm: z.string().min(1).max(200), password: z.string().max(1024).optional() });

/** What deleting the active household would do (GET /api/v1/household/deletion). */
export interface HouseholdDeletionInfo {
  /** It's the only household they're in: their account is deleted with it, in the same step. */
  alsoAccount: boolean;
  /** Confirm with the password (else a sign-in in the last 15 minutes) — when the account goes too. */
  needsPassword: boolean;
}

/** Settings → Security → Delete account: the account's email, typed; and its password, if it has one. */
export const accountDeleteInput = z.object({ confirm: z.string().min(1).max(320), password: z.string().max(1024).optional() });

/** What deleting an account would do (GET /api/v1/security/account). */
export interface AccountDeletionInfo {
  /** Households it owns with others in them: hand over or delete them first. */
  blockers: { id: string; name: string }[];
  /** Households only it is in: deleted with it. */
  households: { id: string; name: string }[];
  /** Confirm with the password (else a sign-in in the last 15 minutes). */
  needsPassword: boolean;
  /** It's the server admin while others have accounts: hand that over first. */
  serverAdmin: boolean;
}

/** Settings → Server (GET /api/v1/server/barcode-lookups): the online barcode database, and its allowance left. */
export interface BarcodeLookupStatus {
  /** Online lookups are switched on (BARCODE_LOOKUP). */
  on: boolean;
  /** As the database said at the last lookup (full again once `resetsAt` has passed); null until one. */
  quota: { limit: number; remaining: number; resetsAt: string; checkedAt: string } | null;
}

/** Settings → Plan & usage (GET /api/v1/plan): the plan, if any, and this period's usage. */
export interface PlanReport {
  /** Null: no plan — a home Ferret, nothing limited. */
  plan: {
    name: string;
    limits: PlanLimits;
    upgradeUrl: string | null;
    manageUrl: string | null;
    /** More of the service's pages for the owner. */
    links: { label: string; url: string }[];
    status: string | null;
  } | null;
  /** The period counted: the plan's (yyyy-mm-dd to yyyy-mm-dd), or the calendar month (yyyy-mm, end null). */
  period: { start: string; end: string | null };
  /** AI actions (a photo 2, a question or a document 1); limit 0 when the plan has no AI. */
  aiActions: PlanMeter;
  /** Null when this server has no online barcode database (only the barcode books). */
  barcodeLookups: PlanMeter | null;
  items: PlanMeter;
  fileBytes: PlanMeter;
  members: PlanMeter;
  /** This period, by person (userId null: Ferret's own background work), most first. */
  people: { userId: string | null; name: string; aiActions: number; asks: number; photos: number; documents: number; barcodeLookups: number }[];
}

/**
 * "Do it for us" (Settings → Household; lib/automations.ts): small things Ferret does by itself after a change, each off
 * until the household's owner or an admin switches it on.
 */
export const householdAutomationsInput = z.object({
  /** Moving a thing (editing its place or box, Move here) counts as seeing it: "Last seen" is the move. */
  moveIsSeen: z.boolean().optional(),
  /** Lending something with no due date makes it due back this many weeks later; null = off. */
  lendWeeks: z.number().int().min(1).max(52).nullable().optional(),
  /** Marking a thing gone ends its open loan and takes it out of its kits. */
  goneEndsOpen: z.boolean().optional(),
  /** Restocking something with a "keep at least" that was on the shopping list sets its purchase date to that day. */
  restockIsPurchase: z.boolean().optional(),
});
export interface HouseholdAutomations {
  moveIsSeen: boolean;
  lendWeeks: number | null;
  goneEndsOpen: boolean;
  restockIsPurchase: boolean;
}

/** Settings → Household: only what's sent changes. */
export const householdSettingsInput = z.object({
  timeZone: z.string().trim().min(1).max(64).refine(isTimeZone, "That isn't a time zone").nullable().optional(),
  currency: z.string().trim().toUpperCase().length(3).refine(isCurrency, "That isn't a currency").optional(),
  /** The Amazon it buys from (www.amazon.co.uk…), or null to work it out from the zone and currency. */
  amazonSite: z.string().trim().toLowerCase().refine((site): boolean => isAmazonSite(site), "That isn't an Amazon store").nullable().optional(),
  /** Per kind: on, off, or null to follow the server's default. */
  aiFill: z.partialRecord(z.enum(aiFillKinds), z.boolean().nullable()).optional(),
  /** "Do it for us": only the switches sent change. */
  automations: householdAutomationsInput.optional(),
});
export type HouseholdSettingsInput = z.infer<typeof householdSettingsInput>;

/** A certificate Ferret's server trusts, or presents to some hosts (Settings → Server → Certificates). */
export interface ServerCertificate {
  id: string;
  name: string;
  subject: string;
  issuer: string;
  /** ISO time it stops being valid. */
  notAfter: string;
  fingerprint: string;
  addedAt: string;
  /** A client certificate's hosts: names, `*.example.lan` for everything under one, or addresses. */
  hosts?: string[];
}

export interface ServerCertificates {
  /** False where the server can't use its own (e.g. a hosted Ferret). */
  available: boolean;
  trusted: ServerCertificate[];
  clients: ServerCertificate[];
}

/** A household at a glance, for home dashboards (GET /api/v1/summary). Counts only. */
export interface HouseholdSummary {
  household: string;
  /** Things kept (not gone). */
  things: number;
  /** What they're worth: current value, else what was paid, times quantity — like the insurance report. */
  valueCents: number;
  /** The household's currency (ISO 4217) that `valueCents` is in (hundredths of it). */
  currency: string;
  /** Everything in the bell, and how many of those are urgent. */
  needsAttention: number;
  urgent: number;
  /** On the shopping list. */
  toBuy: number;
  /** Books the household finished this year (everyone's reads, in the household's time zone). */
  booksReadThisYear: number;
}

// ── AI: filling in by itself, suggested maintenance, sorting, estimates, duplicates ──
/**
 * What the AI may fill in by itself, when a household lets it (lib/ai-fill.ts): only empty fields, only what the model
 * read plainly. "details": brand, model, serial, barcode, purchase date, price paid (and the name of an unnamed
 * "New item"); "returnBy": the return-by date from a receipt; "warranty": a warranty from a receipt or card, when the
 * purchase date is known. Never: merging, values, renaming what a person named, gone/sold, maintenance schedules.
 */
/** One field the AI filled in by itself. */
export interface AiFill {
  /** What it wrote (a warranty: its end date). */
  value: string | number;
  /** The file it read it from. */
  from: string | null;
  attachmentId: string | null;
  at: string;
  /** For "warranty": the warranty it added (Undo removes it). */
  warrantyId?: string;
}

/** The "Filled in by AI" list: one row per field still waiting to be confirmed. */
export interface AiFillEntry {
  itemId: string;
  itemName: string;
  field: string;
  label: string;
  value: string | number;
  from: string | null;
  /** The file it was read from (it may have been removed since). */
  attachmentId: string | null;
  at: string;
}

/** Suggested maintenance (household-wide): schedules found in manuals, or typical upkeep for an item's kind. */
export interface SuggestedTask {
  id: string;
  itemId: string;
  itemName: string;
  title: string;
  intervalCount: number;
  intervalUnit: (typeof intervalUnits)[number];
  source: "manual" | "typical";
  attachmentId: string | null;
  /** The manual's file name. */
  filename: string | null;
  createdAt: string;
}

/** Sorting an import's lines (AI-1): which to keep, and a category from the household's own. */
export const importTriageInput = z.object({
  rows: z
    .array(z.object({ name: z.string().trim().min(1).max(300), category: z.string().trim().max(200).optional() }))
    .min(1)
    .max(3000),
});
export type ImportTriageInput = z.infer<typeof importTriageInput>;
export interface ImportTriageRow {
  /** False: looks like a consumable or something not worth keeping a record of. */
  keep: boolean;
  /** A category path from the household's own ("Tools › Power tools"), or null. */
  category: string | null;
}

/** Background AI work the browser is waiting for (GET /ai-runs/:id). */
export interface AiRunStatus<T = unknown> {
  id: string;
  status: "pending" | "done" | "failed";
  /** For a run done in parts: how many are done. */
  done?: number;
  total?: number;
  result: T | null;
  error: string | null;
}

/** Plain words → Everything's filters (AI-2). */
export const filtersFromTextInput = z.object({ text: z.string().trim().min(3).max(300) });

/** "Say it" / "Type it": a sentence about one thing ("DeWalt drill, garage top shelf, $129 last March"). */
export const itemFromTextInput = z.object({ text: z.string().trim().min(2).max(500) });
/** What the AI read from it, for the person to check before adding — places, boxes, categories and tags are the household's own. */
export interface ItemDraft {
  name: string | null;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  quantity: number | null;
  locationId: string | null;
  /** The place's path, to show. */
  place: string | null;
  /** In one of the household's boxes. */
  containerItemId: string | null;
  box: string | null;
  categoryId: string | null;
  category: string | null;
  tags: string[];
  valueCents: number | null;
  purchaseDate: string | null;
  purchasePriceCents: number | null;
  description: string | null;
  isContainer: boolean;
}

/**
 * "To confirm": everything the AI suggested that's waiting for a person, in one list — things whose photos and
 * receipts have suggestions (with the files, to show them as on the thing's page), replacement-cost estimates not
 * used yet, and how many are waiting in the other lists (each has its own screen).
 */
export interface ToConfirm {
  items: { item: ItemListing; attachments: Attachment[]; warranties: { endsOn: string }[] }[];
  estimates: { itemId: string; name: string; photoId: string | null; cents: number; reasoning: string; valueCents: number | null; purchasePriceCents: number | null }[];
  counts: { aiFilled: number; duplicates: number; suggestedTasks: number; paperless: number; roomScans: number; inbox: number };
}

/** Ask for replacement-cost estimates for several things at once: these, or every thing with no value or price yet. */
export const replacementEstimatesInput = z.union([
  z.object({ itemIds: z.array(z.string()).min(1).max(50) }),
  z.object({ missing: z.literal("value") }),
]);
export interface FiltersFromText {
  /** Everything's filter values, as its link would carry them (e.g. { category: "…id", missing: "receipt" }). */
  filters: Record<string, string>;
  /** Words for each, to show as chips. */
  chips: { key: string; label: string }[];
  /** What it couldn't turn into a filter (shown as the search words). */
  query: string | null;
}

/** Two items that may be the same thing (AI-4). */
export interface DuplicatePair {
  a: DuplicateSide;
  b: DuplicateSide;
  /** Why they look alike, in words. */
  reasons: string[];
}
export interface DuplicateSide {
  id: string;
  name: string;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  place: string | null;
  photoId: string | null;
  createdAt: string;
}

/** Merging two items: which one's value to keep where they differ (default: the survivor's, else the other's). */
export const mergeInput = z.object({
  from: z.string().min(1).describe("The item merged away (it goes to Recently deleted)"),
  take: z.array(z.string().max(40)).max(40).default([]).describe("Fields to take from the merged-away item where both have a value"),
});
export type MergeInput = z.infer<typeof mergeInput>;

// ── Paperless-ngx: documents from a household's Paperless, to sort into things ───────────
/** Connecting a household's Paperless-ngx (Settings → Household, owners/admins with a real sign-in). */
export const paperlessInput = z.object({
  url: z.url({ protocol: /^https?$/, error: "Use Paperless's address, starting with https:// (or http://)" }).max(500),
  /** Paperless → Settings → My profile → API auth token. Left out on a change: the one kept stays. */
  token: z.string().trim().min(20).max(200).optional(),
  /** The tag Ferret watches: documents with it come to Ferret's Paperless inbox. */
  tag: z.string().trim().min(1).max(128).default("ferret"),
  /** true: the file is copied into Ferret (read, kept with its backups); false: only a link to it in Paperless. */
  copyFiles: z.boolean().default(true),
});
export type PaperlessInput = z.infer<typeof paperlessInput>;

export interface PaperlessConnection {
  url: string;
  host: string;
  tag: string;
  copyFiles: boolean;
  /** Paperless's user the token belongs to (from the last check). */
  user: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export const paperlessDocumentStatuses = ["new", "added", "attached", "dismissed"] as const;
export type PaperlessDocumentStatus = (typeof paperlessDocumentStatuses)[number];

/** One document from Paperless, in Ferret's inbox (or found by a search). `id` is Paperless's own number. */
export interface PaperlessDocument {
  id: number;
  title: string;
  correspondent: string | null;
  /** The document's date in Paperless (yyyy-mm-dd). */
  created: string | null;
  /** The first words Paperless read in it. */
  excerpt: string;
  /** Opens it in Paperless. */
  url: string;
  status: PaperlessDocumentStatus;
  /** The thing it was added as or attached to. */
  item: { id: string; name: string } | null;
  /** A thing it may belong to (its words match), for a new one. */
  match: { id: string; name: string } | null;
  /** Ferret can copy the file (a PDF or a picture); otherwise only a link. */
  copyable: boolean;
}

export const paperlessAttachInput = z.object({ itemId: z.string().min(1) });
export const paperlessAddInput = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  locationId: z.string().min(1).nullish(),
});
export type PaperlessAddInput = z.infer<typeof paperlessAddInput>;

/** One part of a thing's sheet (GET /items/:id/sheet): fields, a text, links, records (a warranty, a task…) and lines. */
export interface ItemSheetSection {
  id: string;
  title: string;
  rows?: [label: string, value: string][];
  text?: string | null;
  links?: { label: string; url: string }[];
  entries?: { title: string; rows: [label: string, value: string][]; text?: string | null; lines?: string[] }[];
  lines?: string[];
}
/**
 * Everything about one thing, written out in the asker's language (GET /items/:id/sheet): what the printable page
 * shows, and what the signed Markdown export (GET /items/:id/export.zip) says.
 */
export interface ItemSheet {
  name: string;
  subtitle: string[];
  sections: ItemSheetSection[];
  photos: { id: string; filename: string; description: string | null }[];
  documents: { id: string; filename: string }[];
  /** Its address in Ferret. */
  url: string;
}
/** The household's signing key (GET /household/signing-key): exports are signed with it; anyone can check them with this. */
export interface SigningKey {
  /** OpenSSH public key: "ssh-ed25519 AAAA… ferret". */
  publicKey: string;
  /** "SHA256:…", as ssh-keygen -l shows it. */
  fingerprint: string;
  /** A line for ssh-keygen's allowed_signers file. */
  allowedSigners: string;
  /** The namespace exports are signed under (ssh-keygen -n). */
  namespace: string;
}

/**
 * What an exported thing's ZIP holds and whether it can be trusted (POST /import/item/check), shown before importing:
 * `ours` — signed by this household's key, nothing changed; `other` — signed by another key (another Ferret, or this
 * one's before its key changed), nothing changed; `unsigned` — no signature; `changed` — a signature that doesn't hold,
 * or files that don't match it.
 */
export interface ItemImportCheck {
  name: string;
  signature: "ours" | "other" | "unsigned" | "changed";
  /** The signing key's fingerprint ("SHA256:…"), when it's signed. */
  fingerprint: string | null;
  /** What doesn't match, in words, for `changed`. */
  problems: string[];
  exportedAt: string | null;
  /** Where it was: "Highland House › Garage" — and the property here with that name, if there is one. */
  place: string | null;
  propertyId: string | null;
  category: string | null;
  counts: { photos: number; documents: number; warranties: number; maintenance: number; repairs: number; loans: number; history: number; stock: number };
  /** Something here already has its serial number: importing adds a second. */
  sameSerial: { id: string; name: string } | null;
}
export interface ItemImportResult {
  itemId: string;
  batchId: string;
  /** Files that couldn't be added (a type Ferret doesn't keep, no room left). */
  skippedFiles: string[];
}
