/**
 * "Download everything": one household's data as a ZIP anyone can open without Ferret — Settings → Household,
 * owners and admins. Unlike a backup (the whole server, encrypted, for Ferret to restore), this is for people:
 *
 *   ferret-export-<household>-<date>/
 *     README.txt                     what's inside, in words
 *     ferret.json                    everything (format "ferret-export", version 1): places, items, warranties and
 *                                    claims, maintenance and its history, stock and its history, HomeKit/Matter
 *                                    pairing codes, providers, categories, tags, labels
 *     items.csv                      the insurance list, for a spreadsheet
 *     files/<owner>/<filename>       the photos and documents (a folder per item, property, place or task), decrypted
 *
 * It's streamed as it's made — one file decrypted at a time, nothing written on the server — so a decrypted copy
 * never sits anywhere but the download. Deleted things (Recently deleted) are left out.
 */
import { youtubeWatchUrl } from "@ferret/shared/utils";
import { itemVideosOf, videosOf } from "./videos";
import { formatMoney } from "@ferret/shared";
import { listTemplates } from "./templates";
import { listCollections } from "./collections";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { organization } from "../db/schema/auth";
import {
  attachment,
  inboxEntry,
  category,
  item,
  itemTag,
  label,
  ownLabel,
  location,
  maintenanceLog,
  maintenanceTask,
  property,
  provider,
  stockMovement,
  itemSighting,
  roomReview,
  roomReviewEntry,
  repair,
  itemNote,
  usageReading,
  stockRule,
  tag,
  user,
  warranty,
  warrantyClaim,
  loan,
  itemReader,
  readingProgress,
  itemRead,
  readingServer,
  readingSource,
} from "../db/schema";
import { exportRows, toCsv } from "./export";
import { pairingByItem } from "./pairing";
import type { FileStore } from "./files";
import type { Caller } from "./inventory";
import { todayFor } from "./household-time";
import { inList } from "./sql";

export const EXPORT_FORMAT = { format: "ferret-export", version: 1 } as const;

const live = <T extends { deletedAt: unknown }>(rows: T[]) => rows.filter((r) => r.deletedAt == null);
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

/** A name that's safe as one part of a path in a ZIP on any computer. */
export function safeName(name: string, fallback = "file") {
  const cleaned = name
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 80);
  return cleaned || fallback;
}

/** Writes entries into a ZIP as a stream; the stream errors (a broken download) if `produce` throws. */
export function zipStream(produce: (add: (name: string, data: Uint8Array, opts?: { compress?: boolean; mtime?: Date }) => Promise<void>) => Promise<void>) {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const ignore = () => {};
  const zip = new Zip((err, chunk, final) => {
    if (err) return void writer.abort(err).catch(ignore);
    writer.write(chunk).catch(ignore);
    if (final) writer.close().catch(ignore);
  });
  void (async () => {
    try {
      await produce(async (name, data, opts = {}) => {
        // Photos and PDFs are already compressed: stored as they are. Text is deflated.
        const entry = opts.compress ? new ZipDeflate(name, { level: 6 }) : new ZipPassThrough(name);
        if (opts.mtime) entry.mtime = opts.mtime;
        zip.add(entry);
        entry.push(data, true);
        await writer.ready; // let the download catch up before the next file
      });
      zip.end();
    } catch (err) {
      console.warn(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
      zip.terminate();
      await writer.abort(err).catch(ignore);
    }
  })();
  return readable;
}

/** Everything one household has, as plain data (ids kept so things can point at each other), with files' ZIP paths. */
export async function householdData(v: Caller, root: string, householdName: string | null, store: FileStore) {
  const h = v.householdId;
  const [properties, places, categories, tags, items, itemTags, files, warranties, claims, tasks, logs, providers, labels] = await Promise.all([
    v.db.select().from(property).where(eq(property.householdId, h)).orderBy(asc(property.name)),
    v.db.select().from(location).where(eq(location.householdId, h)).orderBy(asc(location.name)),
    v.db.select().from(category).where(eq(category.householdId, h)).orderBy(asc(category.name)),
    v.db.select().from(tag).where(eq(tag.householdId, h)).orderBy(asc(tag.name)),
    v.db.select().from(item).where(and(eq(item.householdId, h), isNull(item.deletedAt))).orderBy(asc(item.name), asc(item.createdAt)),
    v.db.select().from(itemTag).where(eq(itemTag.householdId, h)),
    v.db.select().from(attachment).where(and(eq(attachment.householdId, h), isNull(attachment.deletedAt))).orderBy(asc(attachment.createdAt)),
    v.db.select().from(warranty).where(and(eq(warranty.householdId, h), isNull(warranty.deletedAt))).orderBy(asc(warranty.endsOn)),
    v.db.select().from(warrantyClaim).where(and(eq(warrantyClaim.householdId, h), isNull(warrantyClaim.deletedAt))).orderBy(asc(warrantyClaim.filedOn)),
    v.db.select().from(maintenanceTask).where(and(eq(maintenanceTask.householdId, h), isNull(maintenanceTask.deletedAt))).orderBy(asc(maintenanceTask.title)),
    v.db.select().from(maintenanceLog).where(eq(maintenanceLog.householdId, h)).orderBy(asc(maintenanceLog.doneOn)),
    v.db.select().from(provider).where(and(eq(provider.householdId, h), isNull(provider.deletedAt))).orderBy(asc(provider.name)),
    v.db.select().from(label).where(eq(label.householdId, h)),
  ]);
  const pairings = await pairingByItem(v, store);
  const loans = await v.db.select().from(loan).where(eq(loan.householdId, v.householdId)).orderBy(loan.since);
  const templates = await listTemplates(v);
  const collections = await listCollections(v);
  const owned = await v.db.select().from(ownLabel).where(eq(ownLabel.householdId, h)).orderBy(asc(ownLabel.createdAt));
  const waiting = await v.db.select().from(inboxEntry).where(eq(inboxEntry.householdId, h)).orderBy(asc(inboxEntry.createdAt));
  const [rules, moves, readings, sightings, reviews, reviewEntries, fixes, datedNotes] = await Promise.all([
    v.db.select().from(stockRule).where(eq(stockRule.householdId, h)),
    v.db.select().from(stockMovement).where(eq(stockMovement.householdId, h)).orderBy(asc(stockMovement.createdAt)),
    v.db.select().from(usageReading).where(eq(usageReading.householdId, h)).orderBy(asc(usageReading.readOn)),
    v.db.select().from(itemSighting).where(eq(itemSighting.householdId, h)),
    v.db.select().from(roomReview).where(eq(roomReview.householdId, h)).orderBy(asc(roomReview.startedAt)),
    v.db.select().from(roomReviewEntry).where(eq(roomReviewEntry.householdId, h)),
    v.db.select().from(repair).where(and(eq(repair.householdId, h), isNull(repair.deletedAt))).orderBy(asc(repair.repairedOn)),
    v.db.select().from(itemNote).where(and(eq(itemNote.householdId, h), isNull(itemNote.deletedAt))).orderBy(asc(itemNote.on)),
  ]);
  // Reading is each person's own: only the downloader's rows go in (lib/reading.ts).
  const [myReaders, myProgress, myReads, servers, sources] = await Promise.all([
    v.db.select().from(itemReader).where(and(eq(itemReader.householdId, h), eq(itemReader.userId, v.userId))),
    v.db.select().from(readingProgress).where(and(eq(readingProgress.householdId, h), eq(readingProgress.userId, v.userId))),
    v.db.select().from(itemRead).where(and(eq(itemRead.householdId, h), eq(itemRead.userId, v.userId))).orderBy(asc(itemRead.createdAt)),
    // The household's reading servers (never their sign-in) and the titles linked to things (lib/reading-servers.ts).
    v.db.select().from(readingServer).where(eq(readingServer.householdId, h)),
    v.db.select().from(readingSource).where(and(eq(readingSource.householdId, h), isNotNull(readingSource.itemId))),
  ]);
  const doers = [...new Set([...logs.map((l) => l.doneBy), ...moves.map((m) => m.userId), ...readings.map((r) => r.userId), ...sightings.map((x) => x.userId), ...reviews.map((r) => r.startedBy)].filter((id): id is string => !!id))];
  const people = doers.length ? await v.db.select({ id: user.id, name: user.name }).from(user).where(inList(user.id, doers)) : [];
  const liveProperties = live(properties);
  const livePlaces = live(places);
  const liveCategories = live(categories);
  const itemIds = new Set(items.map((i) => i.id));
  const who = new Map(people.map((p) => [p.id, p.name]));
  const providerName = new Map(providers.map((p) => [p.id, p.name]));

  const propertyName = new Map(liveProperties.map((p) => [p.id, p.name]));
  const placeById = new Map(livePlaces.map((p) => [p.id, p]));
  const placePath = (id: string | null): string | null => {
    const parts: string[] = [];
    let at = id ? placeById.get(id) : undefined;
    const top = at?.propertyId;
    for (let hops = 0; at && hops < 50; hops++) {
      parts.unshift(at.name);
      at = at.parentId ? placeById.get(at.parentId) : undefined;
    }
    if (!parts.length) return null;
    return [propertyName.get(top!) ?? null, ...parts].filter(Boolean).join(" › ");
  };
  const categoryById = new Map(liveCategories.map((c) => [c.id, c]));
  const categoryPath = (id: string | null) => {
    const parts: string[] = [];
    for (let at = id ? categoryById.get(id) : undefined, hops = 0; at && hops < 50; at = at.parentId ? categoryById.get(at.parentId) : undefined, hops++) parts.unshift(at.name);
    return parts.length ? parts.join(" › ") : null;
  };
  const tagName = new Map(tags.map((t) => [t.id, t.name]));
  const labelFor = (key: "itemId" | "locationId", id: string) => labels.find((l) => l[key] === id)?.code ?? null;

  // A folder per thing, property, place or maintenance task that has files (its name, made unique), a file per upload
  // (its name, made unique in the folder). Files of something deleted aren't included.
  const liveTasks = tasks.filter((t) => !t.itemId || itemIds.has(t.itemId));
  const taskVideos = await videosOf(v, liveTasks.map((t) => t.id));
  const thingVideos = await itemVideosOf(v, items.map((i) => i.id));
  const taskById = new Map(liveTasks.map((t) => [t.id, t]));
  const itemName = new Map(items.map((i) => [i.id, i.name]));
  const ownerOf = (f: (typeof files)[number]): { key: string; name: string } | null => {
    if (f.itemId) return itemIds.has(f.itemId) ? { key: f.itemId, name: safeName(itemName.get(f.itemId)!, "item") } : null;
    if (f.propertyId) return propertyName.has(f.propertyId) ? { key: f.propertyId, name: safeName(propertyName.get(f.propertyId)!, "property") } : null;
    if (f.locationId) return placeById.has(f.locationId) ? { key: f.locationId, name: safeName((placePath(f.locationId) ?? "place").replaceAll(" › ", " - "), "place") } : null;
    if (f.inboxId) return { key: "inbox", name: "Inbox" };
    const task = f.taskId ? taskById.get(f.taskId) : undefined;
    return task ? { key: task.id, name: safeName(`Maintenance - ${task.title}`, "maintenance") } : null;
  };
  const folders = new Map<string, string>();
  const usedFolders = new Set<string>();
  const used = new Set<string>();
  const filePaths = new Map<string, string>();
  for (const f of files) {
    const owner = ownerOf(f);
    if (!owner) continue;
    let folder = folders.get(owner.key);
    if (!folder) {
      folder = usedFolders.has(owner.name.toLowerCase()) ? `${owner.name} (${owner.key.slice(0, 8)})` : owner.name;
      usedFolders.add(folder.toLowerCase());
      folders.set(owner.key, folder);
    }
    const name = safeName(f.filename);
    const dot = name.lastIndexOf(".");
    let path = `${root}/files/${folder}/${name}`;
    for (let n = 2; used.has(path.toLowerCase()); n++) {
      path = `${root}/files/${folder}/${dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`}`;
    }
    used.add(path.toLowerCase());
    filePaths.set(f.id, path);
  }
  const inZip = (path: string | undefined) => (path ? path.slice(root.length + 1) : null);
  /** A file as ferret.json lists it, under whatever it belongs to. */
  const fileEntry = (f: (typeof files)[number]) => ({
    id: f.id,
    kind: f.kind,
    filename: f.filename,
    contentType: f.contentType,
    size: f.size,
    file: inZip(filePaths.get(f.id)),
    addedAt: iso(f.createdAt),
    /** What the photo shows / the document says, as read by Ferret (empty if never read). */
    description: f.analysis?.description || null,
    text: f.analysis?.text || null,
  });
  const filesOf = (pick: (f: (typeof files)[number]) => boolean) => files.filter((f) => filePaths.has(f.id) && pick(f)).map(fileEntry);

  const data = {
    ...EXPORT_FORMAT,
    exportedAt: new Date().toISOString(),
    household: { name: householdName, currency: v.currency },
    notes: `Money is in hundredths of the household's currency, ${v.currency} (12900 = ${formatMoney(12900, v.currency, { exact: true, locale: "en-US" })}); dates are yyyy-mm-dd; \`file\` paths are relative to this folder.`,
    properties: liveProperties.map((p) => ({
      id: p.id,
      name: p.name,
      type: p.type,
      address: { street: p.street, city: p.city, region: p.region, postalCode: p.postalCode, country: p.country },
      yearBuilt: p.yearBuilt,
      valueCents: p.valueCents,
      notes: p.notes,
      /** Its own photos and documents (a deed, the insurance policy, an inspection report). */
      files: filesOf((f) => f.propertyId === p.id),
    })),
    places: livePlaces.map((p) => ({
      id: p.id,
      propertyId: p.propertyId,
      parentId: p.parentId,
      name: p.name,
      path: placePath(p.id),
      notes: p.notes,
      label: labelFor("locationId", p.id),
      files: filesOf((f) => f.locationId === p.id),
      /** Room reviews of it: when, by whom, and what each thing checked turned out to be (here, moved, gone, missing). */
      reviews: reviews
        .filter((r) => r.locationId === p.id)
        .map((r) => ({
          startedAt: iso(r.startedAt),
          finishedAt: r.finishedAt ? iso(r.finishedAt) : null,
          by: r.startedBy ? (who.get(r.startedBy) ?? null) : null,
          checked: reviewEntries.filter((e) => e.reviewId === r.id && itemIds.has(e.itemId)).map((e) => ({ itemId: e.itemId, found: e.outcome, at: iso(e.at) })),
        })),
    })),
    categories: liveCategories.map((c) => ({ id: c.id, parentId: c.parentId, name: c.name, path: categoryPath(c.id), fields: c.fields ?? [], lifespanYears: c.lifespanYears })),
    /** Kinds of thing with their own fields (a coin's year, mint mark…): items' templateId, values in customFields. */
    templates: templates.map((t) => ({ id: t.id, name: t.name, fields: t.fields, categoryId: t.categoryId, tags: t.tags })),
    /** Collections: items' collectionId; `wanted` items are its want list (not owned). */
    collections: collections.map((c) => ({ id: c.id, name: c.name, description: c.description, templateId: c.templateId })),
    tags: tags.map((t) => t.name),
    /** Your own reading of the household's books (only yours: everyone downloads their own). */
    reading: myReaders
      .filter((r) => itemIds.has(r.itemId))
      .map((r) => ({
        itemId: r.itemId,
        status: r.status,
        toRead: r.toRead,
        rating: r.rating,
        progress: myProgress.filter((p) => p.itemId === r.itemId).map((p) => ({ format: p.format, percent: p.percent, page: p.page, seconds: p.seconds, from: p.source, at: iso(p.updatedAt) })),
        reads: myReads.filter((x) => x.itemId === r.itemId).map((x) => ({ format: x.format, startedOn: x.startedOn, finishedOn: x.finishedOn, outcome: x.outcome })),
      })),
    /** E-book, comic and audiobook servers the household connected (never how Ferret signs in to them). */
    readingServers: servers.map((r) => ({ id: r.id, kind: r.kind, name: r.name, url: r.url })),
    /** Titles on those servers that are copies of things here. */
    readingSources: sources
      .filter((r) => itemIds.has(r.itemId!))
      .map((r) => ({ itemId: r.itemId, serverId: r.serverId, format: r.format, title: r.title, authors: r.authors, isbn: r.isbn, series: r.series, position: r.position })),
    /** Tags used as kits (things that go together: Pack, Unpack, Check the kit). */
    kits: tags.filter((t) => t.kit).map((t) => ({ name: t.name, checkedAt: t.kitCheckedAt ? iso(t.kitCheckedAt) : null })),
    providers: providers.map((p) => ({
      id: p.id,
      name: p.name,
      trade: p.trade,
      contactName: p.contactName,
      phone: p.phone,
      email: p.email,
      website: p.website,
      address: p.address,
      notes: p.notes,
    })),
    items: items.map((i) => ({
      id: i.id,
      name: i.name,
      /** How-to videos (YouTube). */
      videos: (thingVideos.get(i.id) ?? []).map((x) => ({ title: x.title, channel: x.channel, url: youtubeWatchUrl(x.videoId) })),
      description: i.description,
      brand: i.brand,
      model: i.model,
      serialNumber: i.serialNumber,
      barcode: i.barcode,
      quantity: i.quantity,
      keepAtLeast: i.minQuantity,
      condition: i.condition,
      purchaseDate: i.purchaseDate,
      installedOn: i.installedOn,
      returnBy: i.returnBy,
      purchasePriceCents: i.purchasePriceCents,
      valueCents: i.valueCents,
      /** Its own expected life in years, if set (else its category's or the typical one). */
      lifespanYears: i.lifespanYears,
      /** What replaced it (an item id in this file), once it's gone. */
      replacedById: i.replacedById,
      /** Repairs: when, what went wrong, what was done, by whom, parts, cost, its warranty and photos (files' ids). */
      repairs: fixes
        .filter((r) => r.itemId === i.id)
        .map((r) => ({
          on: r.repairedOn,
          problem: r.problem,
          work: r.work,
          provider: r.providerId ? (providerName.get(r.providerId) ?? null) : null,
          parts: r.parts,
          costCents: r.costCents,
          warrantyId: r.warrantyId,
          files: files.filter((f) => f.repairId === r.id).map((f) => f.id),
        })),
      notes: i.notes,
      /** Dated notes: on its life's timeline at that day. */
      datedNotes: datedNotes.filter((n) => n.itemId === i.id).map((n) => ({ on: n.on, text: n.text })),
      favorite: i.favorite,
      heir: i.heir,
      /** Null while you still have it. */
      gone: i.disposition ? { what: i.disposition, on: i.disposedOn, amountCents: i.disposalCents, to: i.disposedTo, note: i.disposalNote } : null,
      categoryId: categoryById.has(i.categoryId ?? "") ? i.categoryId : null,
      category: categoryPath(i.categoryId),
      placeId: placeById.has(i.locationId ?? "") ? i.locationId : null,
      place: placePath(i.locationId),
      isBox: i.isContainer,
      inBoxId: i.containerItemId && itemIds.has(i.containerItemId) ? i.containerItemId : null,
      tags: itemTags.filter((t) => t.itemId === i.id).map((t) => tagName.get(t.tagId)).filter(Boolean),
      customFields: i.customFields ?? {},
      templateId: i.templateId,
      collectionId: i.collectionId,
      /** Its place in the collection's order (a series' volume), and how that reads when a number doesn't say it. */
      collectionNumber: i.collectionNumber,
      collectionLabel: i.collectionLabel,
      wanted: i.wanted,
      links: i.links ?? [],
      label: labelFor("itemId", i.id),
      /** Labels people brought (asset tags, stickers from elsewhere), as scanned. */
      ownLabels: owned.filter((o) => o.itemId === i.id).map((o) => o.code),
      /** HomeKit / Matter pairing codes, opened (`qr` is the QR code's text). */
      pairingCodes: pairings.get(i.id) ?? [],
      /** Lent out or borrowed, now and before. */
      loans: loans
        .filter((l) => l.itemId === i.id)
        .map((l) => ({ direction: l.direction, person: l.person, email: l.email, since: l.since, dueOn: l.dueOn, returnedOn: l.returnedOn, note: l.note })),
      /** Maintenance by use: what it counts (miles, hours…) and every reading. */
      usage: i.usageUnit
        ? {
            unit: i.usageUnit,
            readings: readings.filter((r) => r.itemId === i.id).map((r) => ({ on: r.readOn, value: r.value, by: r.userId ? (who.get(r.userId) ?? null) : null, note: r.note })),
          }
        : null,
      /** Scan to count: what scanning each code does, and every change to the count. */
      stock: {
        codes: rules.filter((r) => r.itemId === i.id).map((r) => ({ code: r.code, does: r.behaviour, step: r.step })),
        history: moves
          .filter((m) => m.itemId === i.id)
          .map((m) => ({ at: iso(m.createdAt), change: m.delta, left: m.quantityAfter, how: m.reason, by: m.userId ? (who.get(m.userId) ?? null) : null, note: m.note, undone: m.undoneAt != null })),
      },
      /** When it was last seen, by kind ("scanned": its label or barcode; "confirmed": Still here; "reviewed": a room review), by whom and how. */
      lastSeen: sightings
        .filter((x) => x.itemId === i.id)
        .map((x) => ({ kind: x.kind, at: iso(x.at), by: x.userId ? (who.get(x.userId) ?? null) : null, how: x.how })),
      /** Since when nobody can find it ("Can't find it"), or null. */
      missingSince: i.missingSince ? iso(i.missingSince) : null,
      /** Away from where it belongs (its place): since when, the note, the kit it was packed with. */
      away: i.awaySince ? { since: iso(i.awaySince), note: i.awayNote, kit: i.awayKitId ? (tagName.get(i.awayKitId) ?? null) : null } : null,
      addedAt: iso(i.createdAt),
      /** How it was added (app, photos, walkthrough, scan, label, spreadsheet, homeassistant, claude, api) and the file's or key's name. */
      addedFrom: i.origin ? { how: i.origin, detail: i.originDetail } : null,
      updatedAt: iso(i.updatedAt),
      files: filesOf((f) => f.itemId === i.id),
      warranties: warranties
        .filter((w) => w.itemId === i.id)
        .map((w) => ({
          id: w.id,
          provider: w.provider,
          startsOn: w.startsOn,
          endsOn: w.endsOn,
          coverage: w.coverage,
          notes: w.notes,
          documentId: w.attachmentId,
          claims: claims
            .filter((c) => c.warrantyId === w.id)
            .map((c) => ({
              id: c.id,
              filedOn: c.filedOn,
              problem: c.problem,
              reference: c.reference,
              status: c.status,
              resolution: c.resolution,
              resolvedOn: c.resolvedOn,
              costCents: c.costCents,
              notes: c.notes,
            })),
        })),
    })),
    maintenance: liveTasks
      .map((t) => ({
        id: t.id,
        title: t.title,
        notes: t.notes,
        itemId: t.itemId,
        placeId: t.locationId && placeById.has(t.locationId) ? t.locationId : null,
        repeats: t.intervalCount && t.intervalUnit ? { every: t.intervalCount, unit: t.intervalUnit } : null,
        /** Also (or only) by use of its item: every so much (in the item's usage unit), next at `dueAt`. */
        byUse: t.usageEvery ? { every: t.usageEvery, dueAt: t.usageDueAt } : null,
        dueOn: t.dueOn,
        lastDoneOn: t.lastDoneOn,
        usuallyDoneBy: t.providerId ? (providerName.get(t.providerId) ?? null) : null,
        manualId: t.attachmentId,
        /** A house-wide task's own files (a thing's task keeps them with the thing). */
        files: filesOf((f) => f.taskId === t.id),
        /** How-to videos (YouTube). */
        videos: (taskVideos.get(t.id) ?? []).map((x) => ({ title: x.title, channel: x.channel, url: youtubeWatchUrl(x.videoId) })),
        history: logs
          .filter((l) => l.taskId === t.id)
          .map((l) => ({
            doneOn: l.doneOn,
            by: l.doneBy ? (who.get(l.doneBy) ?? null) : null,
            provider: l.providerId ? (providerName.get(l.providerId) ?? null) : null,
            note: l.note,
            costCents: l.costCents,
            /** Its invoice or photos (files' ids, listed with whatever they belong to). */
            files: files.filter((f) => f.doneId === l.id && filePaths.has(f.id)).map((f) => f.id),
          })),
      })),
    /** Photos and receipts waiting in the inbox to be added (read, not anyone's yet). */
    inbox: waiting.map((e) => ({
      id: e.id,
      kind: e.kind,
      addedAt: iso(e.createdAt),
      note: e.note,
      link: e.link,
      files: filesOf((f) => f.inboxId === e.id),
    })),
  };
  return { data, files: files.filter((f) => filePaths.has(f.id)).map((f) => ({ ...f, path: filePaths.get(f.id)! })) };
}

const README = (household: string, currency: string, counts: { items: number; files: number }) => `Ferret export — ${household}
Made ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC: ${counts.items} items, ${counts.files} photos and documents.

ferret.json   Everything: properties and places, items (with their warranties and claims, files, tags,
              custom fields and links), maintenance and its history, service providers, categories.
              Money is in hundredths of ${currency} (12900 = ${formatMoney(12900, currency, { exact: true, locale: "en-US" })}); dates are yyyy-mm-dd.
items.csv     The insurance list (one row per item, as in Ferret's report) — opens in any spreadsheet.
files/        Every photo and document, in a folder per item, property, place or maintenance task, as they were uploaded.

These files are not encrypted: keep this somewhere safe.
`;

/** The ZIP download: its file name, and the stream that makes it. */
export async function householdExport(v: Caller, files: FileStore) {
  const date = todayFor(v);
  const [home] = await v.db.select({ name: organization.name }).from(organization).where(eq(organization.id, v.householdId));
  const householdName = home?.name ?? "household";
  // Plain ASCII: it's also the download's name (a header).
  const slug = householdName.normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 40) || "household";
  const root = `ferret-export-${slug}-${date}`;
  const { data, files: uploads } = await householdData(v, root, home?.name ?? null, files);
  const csv = toCsv(await exportRows(v), { currency: v.currency });
  const text = new TextEncoder();
  const stream = zipStream(async (add) => {
    await add(`${root}/README.txt`, text.encode(README(householdName, v.currency, { items: data.items.length, files: uploads.length })), { compress: true });
    await add(`${root}/ferret.json`, text.encode(JSON.stringify(data, null, 2)), { compress: true });
    await add(`${root}/items.csv`, text.encode(csv), { compress: true });
    for (const f of uploads) {
      // An original removed to free space: its small copy instead.
      const bytes = await files.get(v.householdId, f.originalRemovedAt && f.thumbnailKey ? f.thumbnailKey : f.blobKey);
      if (bytes) await add(f.path, bytes, { mtime: f.createdAt });
    }
  });
  return { filename: `${root}.zip`, stream };
}
