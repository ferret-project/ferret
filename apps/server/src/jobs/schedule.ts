/**
 * Every background job and when the periodic ones run, for any entry point: server.ts (Node) registers the handlers
 * with its job runner and drives the periodic work with timers; another runtime drives the same schedule its own way.
 * Only what's configured is registered (no push, no reminder job).
 */
import { ALERT_JOB, sendAlertsJob } from "../lib/alerts";
import type { Extensions } from "../app";
import { KEY_FILE_JOB, keyFileNotice } from "../lib/key-file-log";
import type { Auth } from "../auth";
import type { Config } from "../config";
import { BACKUP_JOB, backupDue, backupJob } from "../lib/backup";
import { DOWNLOAD_JOB, downloadJob } from "../lib/downloads";
import { VERIFY_EMAIL_JOB, sendVerificationJob } from "../lib/email-verification";
import { INVITE_EMAIL_JOB, sendInvitationJob } from "../lib/invitation-email";
import type { FileStore } from "../lib/files";
import { ensureFullText, refreshFullText } from "../lib/fulltext";
import { MAGIC_LINK_JOB, magicLinkJob } from "../lib/magic-link";
import { RESET_JOB, passwordResetJob } from "../lib/password-reset";
import { PRODUCT_JOB, PRODUCT_PHOTOS_JOB, productLookupJob, productPhotosJob } from "../lib/products";
import { aboutServer, alertServiceErrors, recordServiceError } from "../lib/service-errors";
import type { Deps, JobHandler, Jobs } from "../ports";
import { DOCUMENT_JOB, PHOTO_JOB, analyzeAttachment } from "./analyze";
import { IMPORT_TRIAGE_JOB, importTriageJob } from "../lib/ai-runs";
import { REPLACEMENT_JOB, replacementJob } from "../lib/replacement";
import { TYPICAL_UPKEEP_JOB, typicalUpkeepJob } from "../lib/typical-upkeep";
import { ROOM_SCAN_JOB, analyzeRoomScan } from "../lib/room-scans";
import { SUPPORT_REFRESH_JOB, supportRefreshJob } from "../lib/support";
import { EXCHANGE_RATES_JOB, exchangeRatesJob } from "../lib/exchange";
import { CARD_READ_JOB, CARD_VALUES_JOB, cardReadJob, cardValuesJob } from "../lib/cards";
import { COLLECTIBLE_READ_JOB, PRICES_JOB, collectibleReadJob, pricesJob } from "../lib/collectibles";
import { SERIES_FOLLOW_JOB, seriesFollowJob } from "../lib/series";
import { ELECTRICITY_JOB, ENERGY_JOB, electricityJob, energyJob } from "../lib/energy";
import { FUEL_OPTIONS_JOB, FUEL_PRICES_JOB, FUEL_VEHICLE_JOB, fuelOptionsJob, fuelPricesJob, fuelVehicleJob } from "../lib/fuel-economy";
import { UPDATE_CHECK_JOB, updateCheckJob } from "../lib/updates";
import { BIKE_JOB, bikeJob } from "../lib/bikes";
import { BACKFILL_JOB, INDEX_JOB, backfillIndex, indexItem } from "./index-item";
import { PDF_BACKFILL_JOB, PDF_THUMB_JOB, pdfThumbnail, pdfThumbnailBackfill } from "./pdf-thumbnail";
import { PURGE_JOB, purgeJob } from "./purge";
import { RECALL_CHECK_JOB, RECALL_SYNC_JOB, recallCheckJob, recallSyncJob } from "./recalls";
import { deleteStaleGuides, REPAIR_GUIDE_JOB, repairGuideJob } from "../lib/repair-guides";
import { VIN_BACKFILL_JOB, VIN_JOB, vinBackfillJob, vinLookupJob } from "../lib/vehicles";
import { REMIND_JOB, sendReminders } from "./remind";
import {
  APP_CONNECTED_JOB,
  appConnectedAlert,
  NEW_PLACE_JOB,
  PASSKEY_ADDED_JOB,
  PASSWORD_CHANGED_JOB,
  SECURITY_ALERT_JOB,
  newPlaceAlert,
  passkeyAddedAlert,
  passwordChanged,
  securityAlert,
} from "./security-alert";
import { NEW_ACCOUNT_JOB, newAccountAlert } from "./new-account";
import { UNLOCK_JOB, sendUnlockLink } from "./unlock";
import { WEBHOOK_JOB, WEBHOOK_STATES_JOB, deliverWebhookJob, webhookStatesJob } from "../lib/webhooks";
import { PAPERLESS_SYNC_JOB, connectedHouseholds, paperlessSyncJob } from "../lib/paperless";
import { READING_PROGRESS_JOB, READING_SYNC_JOB, progressToSync, readingProgressJob, readingSyncJob, serversToSync } from "../lib/reading-servers";

const SERVICE_ALERT_JOB = "service-errors.alert";

export interface Schedule {
  handlers: Record<string, JobHandler>;
  /** Once when the server starts: catch up on what changed while it was off. */
  atStart(): Promise<void>;
  /** Services that started failing: tell the server admin (at most once every 6 hours per service). */
  every10Minutes(): Promise<void>;
  /** Reminders (each household from REMIND_HOUR where it is) and the nightly backup (from BACKUP_HOUR). */
  hourly(): Promise<void>;
  /** Deleted things purged after 30 days; recalls checked (when switched on). */
  daily(): Promise<void>;
}

export function jobSchedule({
  deps,
  files,
  auth,
  config,
  jobs,
  extensions,
}: {
  deps: Deps;
  files: FileStore;
  auth: Auth;
  config: Config;
  jobs: Jobs;
  /** The same extensions createApp got: their jobs run alongside Ferret's. */
  extensions?: Extensions;
}): Schedule {
  const { db } = deps;
  const appUrl = config.PUBLIC_URL;
  const mailUrl = config.MAIL_URL;
  const search = deps.ai && deps.vectors;
  const reminders = deps.push || deps.notifier;

  // Uploads and edits return at once; analysis, then search indexing, happen here.
  const onItemChanged = async (itemId: string) => {
    await refreshFullText(db, itemId);
    if (deps.vectors) await jobs.enqueue(INDEX_JOB, { itemId });
  };
  const analyze = analyzeAttachment({
    db,
    files,
    ai: deps.ai,
    chat: deps.chat,
    images: deps.images,
    documents: deps.documents,
    pdfPages: deps.pdfPages,
    analytics: deps.analytics,
    entitlements: deps.entitlements,
    limits: deps.documentLimits,
    onItemChanged,
    full: deps,
  });

  const handlers: Record<string, JobHandler> = {
    [PHOTO_JOB]: analyze,
    [DOCUMENT_JOB]: analyze,
    [ROOM_SCAN_JOB]: analyzeRoomScan({ db, files, ai: deps.ai, entitlements: deps.entitlements }),
    [CARD_READ_JOB]: cardReadJob({ ...deps, files }),
    [CARD_VALUES_JOB]: cardValuesJob(deps),
    [COLLECTIBLE_READ_JOB]: collectibleReadJob({ ...deps, files, filesKey: config.FILES_KEY }),
    [PRICES_JOB]: pricesJob({ ...deps, filesKey: config.FILES_KEY }),
    [SERIES_FOLLOW_JOB]: seriesFollowJob(deps, config.FILES_KEY),
    [ENERGY_JOB]: energyJob(deps),
    [ELECTRICITY_JOB]: electricityJob(deps),
    [FUEL_OPTIONS_JOB]: fuelOptionsJob(deps),
    [FUEL_VEHICLE_JOB]: fuelVehicleJob(deps),
    [FUEL_PRICES_JOB]: fuelPricesJob(deps),
    [BIKE_JOB]: bikeJob(deps),
    [SUPPORT_REFRESH_JOB]: supportRefreshJob(deps),
    [EXCHANGE_RATES_JOB]: exchangeRatesJob(deps),
    [DOWNLOAD_JOB]: downloadJob({ ...deps, files, maxBytes: config.MAX_UPLOAD_MB * 1024 * 1024 }),
    [SECURITY_ALERT_JOB]: securityAlert({ ...deps, files, appUrl }),
    [NEW_PLACE_JOB]: newPlaceAlert({ ...deps, files, appUrl, mailUrl }),
    [KEY_FILE_JOB]: keyFileNotice({ ...deps, files, appUrl, mailUrl }),
    [UNLOCK_JOB]: sendUnlockLink({ ...deps, files, appUrl, mailUrl }),
    [RESET_JOB]: passwordResetJob({ db, auth }),
    [MAGIC_LINK_JOB]: magicLinkJob({ db, auth }),
    [PASSKEY_ADDED_JOB]: passkeyAddedAlert({ ...deps, files, appUrl, mailUrl }),
    [APP_CONNECTED_JOB]: appConnectedAlert({ ...deps, files, appUrl, mailUrl }),
    [VERIFY_EMAIL_JOB]: sendVerificationJob({ notifier: deps.notifier, db: deps.db, catalogs: deps.catalogs, mailUrl }),
    [INVITE_EMAIL_JOB]: sendInvitationJob({ ...deps, appUrl, mailUrl }),
    [PASSWORD_CHANGED_JOB]: passwordChanged({ ...deps, files, appUrl, mailUrl }),
    [NEW_ACCOUNT_JOB]: newAccountAlert({ db: deps.db, appUrl, adminWebhook: config.ADMIN_WEBHOOK_URL }),
    [SERVICE_ALERT_JOB]: async () => void (await alertServiceErrors({ ...deps, files, appUrl, about: aboutServer(config, deps), mailUrl, adminWebhook: config.ADMIN_WEBHOOK_URL })),
    [RECALL_SYNC_JOB]: recallSyncJob(deps),
    [RECALL_CHECK_JOB]: recallCheckJob(deps),
    [VIN_JOB]: vinLookupJob(deps),
    [VIN_BACKFILL_JOB]: vinBackfillJob(deps),
    [REPAIR_GUIDE_JOB]: repairGuideJob(deps),
    [PURGE_JOB]: purgeJob({ ...deps, files }),
  };
  if (deps.pdfPages && deps.images) {
    handlers[PDF_THUMB_JOB] = pdfThumbnail({ db, files, pdfPages: deps.pdfPages, images: deps.images });
    handlers[PDF_BACKFILL_JOB] = pdfThumbnailBackfill({ db, jobs });
  }
  if (deps.products || deps.books || deps.openFacts) handlers[PRODUCT_JOB] = productLookupJob(deps);
  if (deps.downloader) handlers[PRODUCT_PHOTOS_JOB] = productPhotosJob(deps, files);
  // The AI helpers that read words (lib/text-ai.ts).
  if (deps.chat ?? deps.ai) {
    handlers[IMPORT_TRIAGE_JOB] = importTriageJob(deps);
    handlers[REPLACEMENT_JOB] = replacementJob(deps);
    handlers[TYPICAL_UPKEEP_JOB] = typicalUpkeepJob(deps);
  }
  if (search) {
    handlers[INDEX_JOB] = indexItem({ db, ai: deps.ai!, vectors: deps.vectors!, profile: deps.searchProfile, limits: deps.documentLimits });
    handlers[BACKFILL_JOB] = backfillIndex({ db, jobs, ai: deps.ai, vectors: deps.vectors, limits: deps.documentLimits });
  }
  if (deps.webhooks) handlers[WEBHOOK_JOB] = deliverWebhookJob({ db, webhooks: deps.webhooks, files, appUrl });
  // What newly needs attention: for webhooks, and for people who asked to hear about recalls (lib/alerts.ts).
  if (deps.webhooks || reminders) handlers[WEBHOOK_STATES_JOB] = webhookStatesJob(deps);
  if (reminders) handlers[ALERT_JOB] = sendAlertsJob({ ...deps, files, appUrl });
  if (deps.paperless) handlers[PAPERLESS_SYNC_JOB] = paperlessSyncJob(deps, files);
  if (deps.readingServers) {
    handlers[READING_SYNC_JOB] = readingSyncJob(deps, files);
    handlers[READING_PROGRESS_JOB] = readingProgressJob(deps, files);
  }
  if (reminders) handlers[REMIND_JOB] = sendReminders({ ...deps, files, appUrl, remindHour: config.REMIND_HOUR, mailUrl });
  if (deps.releases) handlers[UPDATE_CHECK_JOB] = updateCheckJob(deps);
  if (deps.backups) handlers[BACKUP_JOB] = backupJob({ db, blobs: deps.blobs, ...deps.backups, filesKey: config.FILES_KEY, keep: config.BACKUP_KEEP });
  const extra = extensions?.jobs?.({ deps, files, auth, config, jobs });
  Object.assign(handlers, extra?.handlers);
  // A job that fails on its last try is given up: in the service error log (as "jobs", by type), so the server admin hears.
  for (const [type, handler] of Object.entries(handlers)) {
    handlers[type] = async (payload, ctx) => {
      const started = Date.now();
      try {
        await handler(payload, ctx);
      } catch (err) {
        if (ctx.lastAttempt) await recordServiceError(db, "jobs", type, err, new Date(), { ms: Date.now() - started }).catch(() => {});
        throw err;
      }
    };
  }

  /** Queues a job; trouble queueing is logged, never thrown into a timer. */
  const enqueue = (type: string) => jobs.enqueue(type, {}).catch((err) => console.warn(`Couldn't queue ${type}: ${String(err)}`));
  const hourly = async () => {
    if (reminders) await enqueue(REMIND_JOB);
    if (deps.webhooks || reminders) await enqueue(WEBHOOK_STATES_JOB); // what newly needs attention, to the webhooks and people that listen
    await deleteStaleGuides(db).catch((err) => console.warn(`Couldn't clear old repair guide answers: ${String(err)}`)); // kept a day at most (iFixit's terms)
    // Each reading server not read for a few hours (lib/reading-servers.ts).
    if (deps.readingServers) {
      const servers = await serversToSync(db).catch(() => [] as string[]);
      for (const serverId of servers) await jobs.enqueue(READING_SYNC_JOB, { serverId }).catch((err) => console.warn(`Couldn't queue a reading server sync: ${String(err)}`));
      // …and each person's own progress there (Kavita).
      const people = await progressToSync(db).catch(() => [] as { serverId: string; userId: string }[]);
      for (const p of people) await jobs.enqueue(READING_PROGRESS_JOB, p).catch((err) => console.warn(`Couldn't queue a reading progress sync: ${String(err)}`));
    }
    if (deps.backups) {
      // One a day from BACKUP_HOUR; a failed one is tried again the next hour.
      const due = await backupDue(db, config.BACKUP_HOUR).catch((err) => console.warn(`Backup check failed: ${String(err)}`));
      if (due) await enqueue(BACKUP_JOB);
    }
    await extra?.hourly?.().catch((err) => console.warn(`An extension's hourly work failed: ${String(err)}`));
  };
  const daily = async () => {
    // Things new, changed or missed since they were last embedded, and a changed embedding model (lib/search-index.ts):
    // also daily, since a runtime with no start (Workers) never runs atStart's.
    if (search) await enqueue(BACKFILL_JOB);
    await enqueue(RECALL_SYNC_JOB);
    if (deps.exchangeRates) await enqueue(EXCHANGE_RATES_JOB); // the day's rates (when switched on)
    if (deps.support) await enqueue(SUPPORT_REFRESH_JOB); // device lists from endoflife.date (when switched on)
    if (deps.releases) await enqueue(UPDATE_CHECK_JOB); // a new version of Ferret (when switched on)
    if (deps.hardcover || deps.collectibles?.comic) await enqueue(SERIES_FOLLOW_JOB); // followed series: a volume that has come out (lib/series.ts)
    await enqueue(PURGE_JOB);
    await extra?.daily?.().catch((err) => console.warn(`An extension's daily work failed: ${String(err)}`));
  };

  return {
    handlers,
    atStart: async () => {
      if (handlers[PDF_BACKFILL_JOB]) await enqueue(PDF_BACKFILL_JOB); // PDFs from before thumbnails
      await daily(); // with the search backfill: anything new or changed while search was off
      await hourly();
      await ensureFullText(db); // fills the keyword index the first time
    },
    every10Minutes: async () => {
      await enqueue(SERVICE_ALERT_JOB);
      // Each connected household's Paperless: new documents with its tag (lib/paperless.ts).
      if (deps.paperless) {
        const households = await connectedHouseholds(db).catch(() => [] as string[]);
        for (const householdId of households) await jobs.enqueue(PAPERLESS_SYNC_JOB, { householdId }).catch((err) => console.warn(`Couldn't queue a Paperless sync: ${String(err)}`));
      }
    },
    hourly,
    daily,
  };
}
