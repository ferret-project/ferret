/**
 * Node entry point (Docker). Wires local adapters into the app,
 * runs migrations, and serves the built web app from the same port.
 */
import { loadCatalogs } from "./adapters/local/catalogs";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { FsBlobs } from "./adapters/local/blobs";
import { FolderBackupTarget, SqliteSnapshots } from "./adapters/local/backup";
import { OpenAiModels } from "./adapters/local/ai";
import { OpenAiChat } from "./adapters/local/chat";
import { createLocalDb, runMigrations } from "./adapters/local/db";
import { ensureDataDir } from "./adapters/local/data-dir";
import { MissingSecret, SECRETS_FILE, resolveSecrets } from "./adapters/local/secrets";
import { DoclingDocuments } from "./adapters/local/docling";
import { SharpImages } from "./adapters/local/images";
import { PdfJsPages } from "./adapters/local/pdf";
import { DbJobs } from "./adapters/local/jobs";
import { WebCryptoPush } from "./lib/web-push";
import { SafeDownloader } from "./adapters/local/download";
import { AppriseNotifier } from "./adapters/local/apprise";
import { NodeWebhookSender } from "./adapters/local/webhooks";
import { UpcItemDb } from "./adapters/local/upcitemdb";
import { AppleMapSnapshots } from "./adapters/local/apple-maps";
import { HomeAssistantWebSocket } from "./adapters/local/home-assistant";
import { CpscRecalls } from "./adapters/local/cpsc";
import { NhtsaVehicles } from "./adapters/local/nhtsa";
import { IfixitGuides } from "./adapters/local/ifixit";
import { YouTubeVideos } from "./adapters/local/youtube";
import { OpenLibraryBooks } from "./adapters/local/openlibrary";
import { MusicBrainzReleases } from "./adapters/local/musicbrainz";
import { OpenFactsProducts } from "./adapters/local/openfacts";
import { EndOfLife } from "./adapters/local/endoflife";
import { FrankfurterRates } from "./adapters/local/frankfurter";
import { ScryfallCards } from "./adapters/local/scryfall";
import { TcgdexCards } from "./adapters/local/tcgdex";
import { RebrickableSets } from "./adapters/local/rebrickable";
import { NumistaCoins } from "./adapters/local/numista";
import { ComicVineIssues } from "./adapters/local/comicvine";
import { TmdbVideos } from "./adapters/local/tmdb";
import { IgdbGames } from "./adapters/local/igdb";
import { DiscogsRecords } from "./adapters/local/discogs";
import { OpenLibraryWorks } from "./adapters/local/openlibrary-works";
import { GoogleBooks } from "./adapters/local/googlebooks";
import { HardcoverApi } from "./adapters/local/hardcover";
import type { Hardcover } from "./ports";
import { hardcoverToken } from "./lib/hardcover";
import { OpenFdaRecalls } from "./adapters/local/openfda";
import { EnergyStarProducts } from "./adapters/local/energystar";
import { BikeIndexRegistry } from "./adapters/local/bikeindex";
import { EbayListings } from "./adapters/local/ebay";
import { EBAY_KEY } from "./lib/market";
import { PcgsGrading } from "./adapters/local/pcgs";
import { PsaGrading } from "./adapters/local/psa";
import { EiaElectricity, EiaFuel } from "./adapters/local/eia";
import { FuelEconomyGov } from "./adapters/local/fueleconomy";
import { LocalDiskSpace } from "./adapters/local/disk";
import { GitHubReleases } from "./adapters/local/github-releases";
import { EIA_KEY } from "./lib/energy";
import { serverKey } from "./lib/server-keys";
import { GOOGLE_BOOKS_KEY } from "./lib/products";
import { IFIXIT_KEY } from "./lib/repair-guides";
import { QdrantVectors } from "./adapters/local/qdrant";
import { VllmReranker } from "./adapters/local/reranker";
import { OpenAiSpeech } from "./adapters/local/speech";
import { docsScriptHashes, mountDocs, mountWebApp } from "./adapters/local/web";
import { markAuthProxy, proxyList, withClientAddress } from "./adapters/local/proxy";
import { NodePaperless } from "./adapters/local/paperless";
import { NodeReadingServers } from "./adapters/local/reading-servers";
import { NodeTls } from "./adapters/local/certificates";
import { applyCertificates, certificatesStamp } from "./lib/certificates";
import { oidcProblem } from "./lib/sso";
import { otherMasterKeys } from "./lib/files";
import { createApp } from "./app";
import { jobSchedule } from "./jobs/schedule";
import { watched } from "./lib/service-errors";
import { doclingOptions, loadConfig, vapidSubject, vapidSubjectProblem } from "./config";

const here = path.dirname(fileURLToPath(import.meta.url));
// The data folder first: the secrets Ferret makes for you live in it (adapters/local/secrets.ts).
const dataDir = path.resolve(process.env.DATA_DIR?.trim() || "./data");
ensureDataDir(dataDir);

const { db } = createLocalDb(`file:${path.join(dataDir, "ferret.db")}`);
// Migrations live next to the bundle in production (dist/migrations) and in ./migrations in dev.
const migrationsFolder = [path.join(here, "migrations"), path.join(here, "../migrations")].find((p) => existsSync(p));
if (!migrationsFolder) throw new Error("Migrations folder not found");
await runMigrations(db, migrationsFolder);

// AUTH_SECRET, FILES_KEY and the push keys: the settings' where set, else the ones Ferret made (or makes now).
const secrets = await resolveSecrets({ dataDir, env: process.env, db }).catch((err: unknown) => {
  if (!(err instanceof MissingSecret)) throw err;
  console.error(err.message);
  process.exit(1);
});
const config = loadConfig(secrets.env);
if (secrets.made.length) {
  const list = secrets.made.length > 1 ? `${secrets.made.slice(0, -1).join(", ")} and ${secrets.made.at(-1)}` : secrets.made[0];
  console.log(`🔑 Made ${list}, kept in ${path.join(dataDir, SECRETS_FILE)}.`);
}
if (!config.publicUrlSet) {
  console.warn(
    `   ⚠ PUBLIC_URL isn't set: sign-ins work from local addresses it's opened at (an IP, umbrel.local…), but links it sends and passkeys use ${config.PUBLIC_URL}. Set PUBLIC_URL to the address people use.`,
  );
}
if (secrets.sources.FILES_KEY === "ferret") {
  console.log("   FILES_KEY is kept in the data folder. Save a copy elsewhere (Settings → Server shows how) — without it, no photo, document or backup can be opened.");
}

// A FILES_KEY other than the one the files were sealed with: stop now, not on the first photo.
const keys = await otherMasterKeys(db, config.FILES_KEY);
if (keys.needed.length) {
  console.error(
    [
      `FILES_KEY is not the key this server's files were sealed with.`,
      `  Set:    ${keys.set}`,
      `  Needed: ${keys.needed.join(", ")}`,
      `Put the original FILES_KEY back (your password manager), or recover it from a key file:`,
      `  node dist/cli.js key recover /path/to/ferret-key-${keys.needed[0]}.json`,
    ].join("\n"),
  );
  process.exit(1);
}

// Optional integrations switch on when configured (see config.ts).
const images = new SharpImages();
const pdfPages = new PdfJsPages();
const jobs = new DbJobs(db);
const apiKey = config.AI_API_KEY;
const ai = config.VISION_URL
  ? new OpenAiModels(
      { vision: config.VISION_URL, embed: config.EMBED_URL ?? config.VISION_URL, apiKey },
      { vision: config.VISION_MODEL, embed: config.EMBED_MODEL },
    )
  : undefined;
const chat = config.CHAT_URL
  ? new OpenAiChat(config.CHAT_URL, config.CHAT_MODEL, { reasoningEffort: config.CHAT_REASONING || undefined, apiKey })
  : undefined;
const documents = config.DOCLING_URL ? new DoclingDocuments(config.DOCLING_URL, doclingOptions(config)) : undefined;
const vectors =
  config.QDRANT_URL && ai ? new QdrantVectors(config.QDRANT_URL, config.QDRANT_API_KEY, config.QDRANT_COLLECTION) : undefined;
const reranker = config.RERANK_URL ? new VllmReranker(config.RERANK_URL, config.RERANK_MODEL, apiKey) : undefined;
const speech = config.SPEECH_URL ? new OpenAiSpeech(config.SPEECH_URL, config.SPEECH_MODEL, apiKey) : undefined;
const push =
  config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY
    ? new WebCryptoPush(config.VAPID_PUBLIC_KEY, config.VAPID_PRIVATE_KEY, vapidSubject(config))
    : undefined;
const notifier = config.APPRISE_URL ? new AppriseNotifier(config.APPRISE_URL) : undefined;
const products = config.BARCODE_LOOKUP === "upcitemdb" ? new UpcItemDb(config.UPCITEMDB_KEY) : undefined;
// Recall checks are switched on (or off) by the server admin in Settings → Server.
const recalls = new CpscRecalls();
// VINs decoded and vehicle recalls, from NHTSA: also off until the server admin switches them on.
const vehicles = new NhtsaVehicles();
// "Repair guides on iFixit" links: off until the server admin switches them on.
const repairGuides = new IfixitGuides(() => serverKey(db, config.FILES_KEY, IFIXIT_KEY));
// How-to videos on maintenance tasks: pasted links described by oEmbed; YouTube search with YOUTUBE_API_KEY.
const videos = new YouTubeVideos(config.YOUTUBE_API_KEY);
// Books by ISBN from Open Library (a second barcode source): off until the server admin switches it on.
const books = new OpenLibraryBooks();
const maps =
  config.APPLE_MAPS_TEAM_ID && config.APPLE_MAPS_KEY_ID && config.APPLE_MAPS_PRIVATE_KEY
    ? new AppleMapSnapshots(config.APPLE_MAPS_TEAM_ID, config.APPLE_MAPS_KEY_ID, config.APPLE_MAPS_PRIVATE_KEY)
    : undefined;
const backups = config.BACKUP_DIR
  ? { snapshots: new SqliteSnapshots(db), target: new FolderBackupTarget(path.resolve(config.BACKUP_DIR)) }
  : undefined;
// The services Ferret calls, watched: every failure goes in the server admin's error log (lib/service-errors.ts).
// (Downloads and Home Assistant reads fail on what people typed, so they're not.)
const catalogs = loadCatalogs();
// Hardcover's lookups renew their own sign-in (lib/hardcover.ts), through the same watched port.
const hardcover: Hardcover | undefined = watched(db, "books (Hardcover)", new HardcoverApi((opts) => hardcoverToken(db, config.FILES_KEY, hardcover!, opts)));

const deps = {
  db,
  catalogs,
  blobs: new FsBlobs(path.join(dataDir, "files")),
  images,
  pdfPages,
  jobs,
  ai: watched(db, "ai", ai),
  chat: watched(db, "chat", chat),
  documents: watched(db, "documents", documents),
  vectors: watched(db, "vectors", vectors),
  reranker: watched(db, "reranker", reranker),
  speech: watched(db, "speech", speech),
  push: watched(db, "push", push),
  notifier: watched(db, "notifier", notifier),
  products: watched(db, "products", products),
  maps: watched(db, "maps", maps),
  backups,
  downloader: new SafeDownloader(),
  // Not watched either: a webhook fails on the address a household gave (its delivery log says why).
  webhooks: new NodeWebhookSender(),
  // Not watched either: a household's own Paperless failing is its connection's trouble (Settings, its bell).
  paperless: new NodePaperless(),
  readingServers: new NodeReadingServers(),
  homeAssistant: new HomeAssistantWebSocket(),
  recalls: watched(db, "recalls", recalls),
  vehicles: watched(db, "vehicles", vehicles),
  repairGuides: watched(db, "repair guides", repairGuides),
  videos: watched(db, "youtube", videos),
  books: watched(db, "books", books),
  // Asked after Open Library once the server admin saves a key; it fetches the key sealed in the database.
  fdaRecalls: watched(db, "recalls (FDA)", new OpenFdaRecalls()),
  energyStar: watched(db, "ENERGY STAR", new EnergyStarProducts()),
  // ENERGY STAR's kWh in money, once the server admin saves an EIA key; it fetches the key sealed in the database.
  electricity: watched(db, "electricity prices (EIA)", new EiaElectricity(() => serverKey(db, config.FILES_KEY, EIA_KEY))),
  fuelEconomy: watched(db, "fuel economy (fueleconomy.gov)", new FuelEconomyGov()),
  // A vehicle's fuel in money, with the same EIA key as electricity prices.
  fuelPrices: watched(db, "fuel prices (EIA)", new EiaFuel(() => serverKey(db, config.FILES_KEY, EIA_KEY))),
  // Free space where the database, files and backups are (Settings → Server, the server check, the admin's bell).
  disk: new LocalDiskSpace([
    { holds: "database", path: dataDir },
    { holds: "files", path: path.join(dataDir, "files") },
    ...(config.BACKUP_DIR ? [{ holds: "backups" as const, path: path.resolve(config.BACKUP_DIR) }] : []),
  ]),
  // "A new version is out": only once the server admin switches it on (Settings → Server → Updates).
  releases: watched(db, "updates (GitHub)", new GitHubReleases(config.FERRET_VERSION)),
  stolenBikes: watched(db, "Bike Index", new BikeIndexRegistry()),
  marketListings: watched(db, "eBay listings", new EbayListings(() => serverKey(db, config.FILES_KEY, EBAY_KEY))),
  grading: { pcgs: watched(db, "graded coins (PCGS)", new PcgsGrading()), psa: watched(db, "graded cards (PSA)", new PsaGrading()) },
  googleBooks: watched(db, "books (Google)", new GoogleBooks(() => serverKey(db, config.FILES_KEY, GOOGLE_BOOKS_KEY))),
  hardcover,
  music: watched(db, "music", new MusicBrainzReleases()),
  openFacts: watched(db, "Open Food Facts", new OpenFactsProducts()),
  support: watched(db, "endoflife.date", new EndOfLife()),
  exchangeRates: watched(db, "exchange rates", new FrankfurterRates()),
  cards: { pokemon: watched(db, "cards (TCGdex)", new TcgdexCards()), magic: watched(db, "cards (Scryfall)", new ScryfallCards()) },
  collectibles: { lego: watched(db, "LEGO (Rebrickable)", new RebrickableSets()), coin: watched(db, "coins (Numista)", new NumistaCoins()), comic: watched(db, "comics (Comic Vine)", new ComicVineIssues()), video: watched(db, "films and TV (TMDB)", new TmdbVideos()), game: watched(db, "video games (IGDB)", new IgdbGames()), record: watched(db, "records (Discogs)", new DiscogsRecords()), book: watched(db, "books by title (Open Library)", new OpenLibraryWorks()) },
  tls: new NodeTls(),
  secrets: { sources: secrets.sources, file: path.join(dataDir, SECRETS_FILE), filesKeyId: keys.set },
};
// Certificates the server admin added for Ferret's own connections (Settings → Server), before anything connects.
await applyCertificates(deps, config.FILES_KEY);
// …and again when they change from outside this process (`cli.js certificates trust`): checked every minute.
let certificatesSeen = await certificatesStamp(db);
setInterval(() => {
  void (async () => {
    const now = await certificatesStamp(db);
    if (now === certificatesSeen) return;
    certificatesSeen = now;
    await applyCertificates(deps, config.FILES_KEY);
    console.log("Certificates changed — applied.");
  })().catch((err: unknown) => console.error("Couldn't re-apply certificates:", err));
}, 60_000).unref();
// The help at /docs, when it's been built (apps/docs): its CSP allows its own inline scripts by hash.
const docsRoot = path.resolve(config.DOCS_DIST);
const hasDocs = existsSync(path.join(docsRoot, "csp.json"));
const { app, files, auth } = createApp(deps, config, { docsScriptHashes: hasDocs ? docsScriptHashes(docsRoot) : [] });

// Background jobs (jobs/schedule.ts — the same list any runtime uses), and the periodic ones on timers.
const schedule = jobSchedule({ deps, files, auth, config, jobs });
jobs.register(schedule.handlers);
await schedule.atStart();
setInterval(() => void schedule.every10Minutes(), 10 * 60 * 1000);
setInterval(() => void schedule.hourly(), 60 * 60 * 1000);
setInterval(() => void schedule.daily(), 24 * 60 * 60 * 1000);
await jobs.start();

if (hasDocs) mountDocs(app, docsRoot);
else console.warn(`Help not found at ${docsRoot} — /docs is off. (pnpm --filter @ferret/docs build)`);

// Web app (SPA), served from the same port.
const webRoot = path.resolve(config.WEB_DIST);
if (existsSync(webRoot)) {
  mountWebApp(app, webRoot);
} else {
  console.warn(`Web app not found at ${webRoot} — API only. (Run the Vite dev server for the UI.)`);
}

// The client's address for Better Auth's limits, the sign-in guard and log, unlock requests and the openings of share
// and borrower links (the only readers of X-Forwarded-For): believed only from TRUSTED_PROXIES.
const trustedProxies = proxyList(config.TRUSTED_PROXIES);
const readsAddress = (req: Request) => /^\/api\/(auth|v1\/sign-in|v1\/shared|v1\/borrowed)\//.test(new URL(req.url).pathname);

// Sign-in by a forward-auth proxy's headers (lib/sso.ts): believed only when the connection itself is from
// TRUSTED_HEADER_PROXIES — marked here, and a mark a client sends is always taken off.
const authProxies = config.TRUSTED_HEADER_AUTH ? proxyList(config.TRUSTED_HEADER_PROXIES) : null;

serve(
  {
    fetch: (req, env) => {
      const peer = env.incoming.socket.remoteAddress;
      const ours = markAuthProxy(req, peer, authProxies);
      return app.fetch(readsAddress(ours) ? withClientAddress(ours, peer, trustedProxies) : ours, env);
    },
    port: config.PORT,
  },
  (info) => {
  console.log(`🐾 Ferret listening on http://localhost:${info.port}  (public: ${config.PUBLIC_URL})`);
  const on = (enabled: unknown, detail: string, hint: string) => (enabled ? detail : `off (${hint})`);
  console.log(`   Photo analysis: ${on(ai, `${config.VISION_MODEL} at ${config.VISION_URL}`, "set VISION_URL")}`);
  console.log(`   Questions/text: ${on(chat ?? ai, chat ? `${config.CHAT_MODEL} at ${config.CHAT_URL}` : `${config.VISION_MODEL} (set CHAT_URL for a stronger model)`, "set VISION_URL or CHAT_URL")}`);
  console.log(`   Document text:  ${on(documents, `docling at ${config.DOCLING_URL}`, "set DOCLING_URL")}`);
  console.log(
    `   Smart search:   ${on(vectors, `${config.EMBED_MODEL}${config.EMBED_URL !== config.VISION_URL ? ` at ${config.EMBED_URL}` : ""} → Qdrant ${config.QDRANT_COLLECTION}`, "set QDRANT_URL and VISION_URL")}`,
  );
  console.log(`   Reranking:      ${on(vectors && reranker, `${config.RERANK_MODEL} at ${config.RERANK_URL}`, "set RERANK_URL")}`);
  console.log(`   Speech to text: ${on(speech, `${config.SPEECH_MODEL} at ${config.SPEECH_URL}`, "set SPEECH_URL")}`);
  console.log("   Recalls:        the US CPSC's recalls, and the FDA's food and medicine recalls by barcode, if the server admin switches them on (Settings → Server)");
  console.log("   Paperless-ngx:  each household can connect its own (Settings → Household)");
  console.log("   Books:          Open Library for ISBNs (then Google Books, with a key), if the server admin switches it on (Settings → Server)");
  console.log("   Open Food Facts: groceries, household goods and toiletries the barcode lookup doesn't know, if the server admin switches it on (Settings → Server)");
  console.log("   Exchange rates: the European Central Bank's, for prices in other currencies, if the server admin switches them on (Settings → Server)");
  console.log("   Device support: endoflife.date's dates for when phones, tablets and the like stop getting updates, if the server admin switches it on (Settings → Server)");
  console.log("   Collectors:     Rebrickable (LEGO), Numista (coins), Comic Vine (comics), TMDB (films, TV), IGDB (games) and Discogs (records), once the server admin saves their free keys (Settings → Server)");
  console.log("   Graded:         PCGS (coins) and PSA (cards) certificates, once the server admin saves their keys (Settings → Server)");
  console.log("   Bike Index:     whether a bike's serial is reported stolen, if the server admin switches it on (Settings → Server)");
  console.log("   eBay:           listings for a thing on eBay now (asking prices), once the server admin saves an eBay keyset (Settings → Server)");
  console.log("   ENERGY STAR:    appliances' certified energy use, if the server admin switches it on (Settings → Server)");
  console.log("   Trading cards:  TCGdex (Pokémon) and Scryfall (Magic) for Scan cards, if the server admin switches them on (Settings → Server)");
  console.log("   Music:          MusicBrainz for Scan music (CDs, records), if the server admin switches it on (Settings → Server)");
  console.log("   Repair guides:  iFixit links for things' brand and model, if the server admin switches them on (Settings → Server)");
  console.log("   Vehicles:       NHTSA's VIN decoding and vehicle recalls, if the server admin switches them on (Settings → Server)");
  console.log(`   Barcode lookup: ${on(products, `UPCitemdb${config.UPCITEMDB_KEY ? " (paid key)" : " (free: 100 a day)"}`, "set BARCODE_LOOKUP=upcitemdb")} + Ferret's own barcode book`);
  console.log(`   Push reminders: ${on(push, `daily from ${config.REMIND_HOUR}:00 (TZ ${process.env.TZ ?? "system"})`, "set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY")}`);
  const subjectProblem = push && vapidSubjectProblem(vapidSubject(config));
  if (subjectProblem) {
    console.warn(`   ⚠ Push to iPhones and Safari won't work: the VAPID subject (${vapidSubject(config)}) ${subjectProblem}. Set VAPID_SUBJECT to a mailto: or https: address on a public domain.`);
  }
  console.log(`   Email:          ${on(notifier && config.MAIL_URL, "through Apprise (password reset, sign-in links, emailed sign-in)", "set MAIL_URL, with APPRISE_URL — needed for password reset")}`);
  console.log(`   Maps:           ${on(maps, "Apple Maps pictures of property addresses", "set APPLE_MAPS_TEAM_ID, APPLE_MAPS_KEY_ID and APPLE_MAPS_PRIVATE_KEY")}`);
  console.log(`   Backups:        ${on(backups, `nightly from ${config.BACKUP_HOUR}:00 to ${config.BACKUP_DIR}, keeping ${config.BACKUP_KEEP}`, "set BACKUP_DIR")}`);
  console.log(`   Other apps:     ${on(notifier, `Apprise at ${config.APPRISE_URL}, daily from ${config.REMIND_HOUR}:00`, "set APPRISE_URL")}`);
  console.log(`   Languages for emails and notifications: ${["English", ...Object.keys(catalogs ?? {})].join(", ")}`);
  console.log(`   Single sign-on: ${on(config.OIDC_ISSUER, `OIDC with ${config.OIDC_ISSUER}`, "set OIDC_ISSUER and OIDC_CLIENT_ID")}${config.TRUSTED_HEADER_AUTH ? `; ${config.TRUSTED_HEADER_EMAIL} from ${config.TRUSTED_HEADER_PROXIES}` : ""}`);
  // Say now, not at someone's first sign-in, when the provider can't be used (an untrusted certificate, a wrong address).
  if (config.OIDC_ISSUER) {
    void oidcProblem(config).then((problem) => problem && console.warn(`   ⚠ Single sign-on won't work yet: ${problem}`));
  }
  },
);
