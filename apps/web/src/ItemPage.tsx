/**
 * Item detail: details, photos and documents, plus the uploader.
 * Uploader styling is adapted from FlyonUI Pro "Dashboard Modal 8" and the
 * photo grid from "Gallery 1"; behaviour is plain React (no FlyonUI JS plugins).
 */
import { ListingButton } from "./Listing";
import { amazonSearchUrl, isBookThing, today } from "@ferret/shared/utils";
import { AwayBanner, MissingBanner, SeenLine } from "./Tracking";
import { LifespanLine } from "./Replacements";
import { ItemRepairs, OwnershipCard, ReplacedLine } from "./Repairs";
import { UsageCard } from "./Usage";
import { ReadingCard } from "./Reading";
import { TopBar } from "./Nav";
import { ItemSearch } from "./ItemSearch";
import { ITEM_SEARCH_EVENT } from "./Search";
import { NotFound } from "./NotFound";
import { PhotoViewer } from "./PhotoViewer";
import type {
  Attachment,
  AttachmentKind,
  CategoryField,
  ItemListing,
  ItemPatch,
  MaintenanceInput,
  Warranty,
  WarrantyClaim,
  WarrantyInput,
} from "@ferret/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, type DragEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { ItemEditor } from "./ItemEditor";
import { api } from "./lib/api";
import { keepRecentOfflineSoon } from "./lib/offline-recent";
import { useCanEdit } from "./lib/auth";
import { categoryHref, itemHref, itemSheetHref, placeHref, tagHref, addedHref, roomScanHref } from "./lib/route";
import { ORIGIN_HOW } from "./lib/origin";
import { BoxContents, LabelBadge } from "./Boxes";
import { flattenCategories, ItemTagsDialog, useCategories } from "./Catalog";
import { mergeFields, useTemplates } from "./Templates";
import { money } from "./lib/money";
import { CollectionBadge, CollectionBanner } from "./Collections";
import { ItemMaintenance, maintenanceKey } from "./Maintenance";
import { suggestedKey } from "./SuggestedMaintenance";
import { FileIcon, formatSize } from "./Files";
import { AiFilledCard } from "./AiFill";
import { ReplacementCard } from "./Replacement";
import { ClaimDialog } from "./Claims";
import { ProductBringBack, ProductSuggestions, VehicleSuggestions } from "./Product";
import { CardDetails } from "./Cards";
import { CollectibleDetails } from "./Collectibles";
import { EnergyCard } from "./Energy";
import { FuelEconomyCard } from "./FuelEconomy";
import { BikeIndexCard } from "./Bikes";
import { MarketListingsCard } from "./Ebay";
import { GradedCard } from "./Graded";
import { DeviceSupport } from "./DeviceSupport";
import { Suggestions, SuggestionsBringBack } from "./Suggestions";
import { Warranties } from "./Warranties";
import { ItemLinks, manualSearchUrl } from "./Links";
import { PartOfLine, PartsCard } from "./Parts";
import { FromWeb } from "./FromWeb";
import { PaperlessAttachButton } from "./Paperless";
import { useFeatures } from "./lib/features";
import { StockCard } from "./Stock";
import { ItemVideos } from "./Videos";
import { PairingCard } from "./Pairing";
import { ItemHistory } from "./History";
import { LoanCard } from "./Loans";
import { RecallCard } from "./PayOff";
import { GoneBanner, GoneDialog } from "./Gone";
import { MergeWith } from "./Duplicates";
import { CapturedPhoto, PhotoCrop } from "./PhotoCrop";
import { t, ph, plural } from "@lingui/core/macro";
import { conditionPhrase } from "./lib/words";
import { Trans } from "@lingui/react/macro";
import { copyText, randomId } from "./lib/secure-context";
import { wasJustScanned } from "./lib/scanned";

/**
 * Types offered by the pickers. HEIC is left out on purpose: iPhone Safari then
 * converts camera-roll photos to JPEG, which every browser can display.
 */
const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/avif,image/gif";
const ANY_ACCEPT = `${PHOTO_ACCEPT},application/pdf`;

interface Upload {
  key: string;
  file: File;
  kind: AttachmentKind;
  progress: number;
  error?: string;
  /** Only network and server errors are worth retrying; a rejected file won't change. */
  retryable?: boolean;
}

export function ItemPage({ itemId, householdId }: { itemId: string; householdId: string }) {
  const qc = useQueryClient();
  const item = useQuery({ queryKey: ["item", householdId, itemId], queryFn: () => api.getItem(itemId) });
  // For the dashboard's Recently viewed: once per opening, once the thing has loaded (a wrong link records nothing).
  const loaded = item.isSuccess;
  useEffect(() => {
    if (!loaded) return;
    api
      .viewed(itemId)
      .then(() => {
        void qc.invalidateQueries({ queryKey: ["recently-viewed", householdId] });
        keepRecentOfflineSoon(householdId); // for browsing offline (lib/offline-recent.ts)
      })
      .catch(() => {}); // offline, or gone meanwhile: nothing to record
  }, [loaded, itemId, householdId, qc]);
  const amazonSite = useQuery({ queryKey: ["household-settings", householdId], queryFn: api.householdSettings, staleTime: 5 * 60_000 }).data?.amazonSite;
  const attachmentsKey = ["attachments", householdId, itemId];
  const attachments = useQuery({
    queryKey: attachmentsKey,
    queryFn: () => api.listAttachments(itemId),
    // Photo analysis finishes in the background; check back until it's done.
    refetchInterval: (q) => (q.state.data?.data.some((a) => a.analysisStatus === "pending") ? 4000 : false),
    // Also in a background tab: it stops by itself once everything is read, and the page is right when it's looked at again.
    refetchIntervalInBackground: true,
  });
  const refreshAttachments = () => qc.invalidateQueries({ queryKey: attachmentsKey });
  const remove = useMutation({ mutationFn: api.deleteAttachment, onSuccess: refreshAttachments });
  const reanalyze = useMutation({ mutationFn: api.analyzeAttachment, onSuccess: refreshAttachments });
  const applySuggestion = useMutation({
    mutationFn: (patch: ItemPatch) => api.updateItem(itemId, patch),
    onSuccess: (updated) => {
      qc.setQueryData(["item", householdId, itemId], updated);
      void qc.invalidateQueries({ queryKey: ["items", householdId] });
      void qc.invalidateQueries({ queryKey: ["attention", householdId] }); // e.g. a "New item" got its name
    },
  });
  const warrantiesKey = ["warranties", householdId, itemId];
  const warranties = useQuery({ queryKey: warrantiesKey, queryFn: () => api.listWarranties(itemId) });
  const refreshWarranties = () => qc.invalidateQueries({ queryKey: warrantiesKey });
  const addWarranty = useMutation({
    mutationFn: (input: WarrantyInput) => api.addWarranty(itemId, input),
    onSuccess: refreshWarranties,
  });
  const removeWarranty = useMutation({ mutationFn: api.deleteWarranty, onSuccess: refreshWarranties });
  const dismiss = useMutation({
    mutationFn: (ids: string[]) => Promise.all(ids.map(api.dismissSuggestions)),
    onSuccess: refreshAttachments,
  });
  const bringBack = useMutation({
    mutationFn: (ids: string[]) => Promise.all(ids.map(api.undismissSuggestions)),
    onSuccess: refreshAttachments,
  });
  const tasks = useQuery({
    queryKey: [...maintenanceKey(householdId), "item", itemId],
    queryFn: () => api.listMaintenance({ itemId, status: "all" }),
  });
  // What's in the sections that hide while empty (below): the same queries as the sections, so one fetch each.
  const repairs = useQuery({ queryKey: ["item", householdId, itemId, "repairs"], queryFn: () => api.listRepairs(itemId) });
  const suggestedTasks = useQuery({ queryKey: [...suggestedKey(householdId), itemId], queryFn: () => api.suggestedTasks(itemId) });
  // Empty sections a chip opened ("Add a warranty"…): shown until another item opens.
  const [opened, setOpened] = useState<{ itemId: string; sections: OptionalSection[] }>({ itemId, sections: [] });
  const isOpen = (section: OptionalSection) => opened.itemId === itemId && opened.sections.includes(section);
  const open = (section: OptionalSection) =>
    setOpened((o) => ({ itemId, sections: [...(o.itemId === itemId ? o.sections : []), section] }));
  // "Estimate replacement cost" asked from the bottom of the page: its answer stays there for this visit.
  const [estimatedHere, setEstimatedHere] = useState(false);
  // "Sold it?" from an ended eBay listing of theirs.
  const [selling, setSelling] = useState(false);
  useEffect(() => setEstimatedHere(false), [itemId]);
  const addTask = useMutation({
    mutationFn: (input: MaintenanceInput) => api.createMaintenance(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: maintenanceKey(householdId) }),
  });
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [editing, setEditing] = useState(false);
  // "Add another like this" (the editor's copy mode): from the page, or from the note after a barcode scan opened it.
  const [copying, setCopying] = useState<"app" | "scan" | null>(null);
  const [mergingWith, setMergingWith] = useState(false);
  const [taggingIt, setTaggingIt] = useState(false);
  const [scannedHere, setScannedHere] = useState(() => wasJustScanned(itemId));
  useEffect(() => setScannedHere(wasJustScanned(itemId)), [itemId]);
  // Search inside this item (ItemSearch.tsx): from the top bar's search, `/` or ⌘K; closed when another item opens.
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    setSearching(false);
    const open = () => {
      setSearching(true);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener(ITEM_SEARCH_EVENT, open);
    return () => window.removeEventListener(ITEM_SEARCH_EVENT, open);
  }, [itemId]);
  const [addingFiles, setAddingFiles] = useState(false);
  const canEdit = useCanEdit(householdId);
  const features = useFeatures();
  const claims = useQuery({ queryKey: ["claims", householdId, itemId], queryFn: () => api.listClaims({ itemId }) });
  const [claimDialog, setClaimDialog] = useState<{ warranty?: Warranty; claim?: WarrantyClaim } | null>(null);
  const categories = useCategories(householdId);
  const templates = useTemplates(householdId);

  const patch = (key: string, changes: Partial<Upload>) =>
    setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...changes } : u)));

  function start(upload: Upload) {
    api
      .uploadAttachment(itemId, upload.file, upload.kind, (progress) => patch(upload.key, { progress }))
      .then(async () => {
        await qc.invalidateQueries({ queryKey: attachmentsKey });
        setUploads((list) => list.filter((u) => u.key !== upload.key));
      })
      .catch((err: Error & { status?: number }) =>
        patch(upload.key, { error: err.message, retryable: !err.status || err.status >= 500 }),
      );
  }

  function addFiles(files: Iterable<File>, kind?: AttachmentKind) {
    const added = [...files].map((file) => ({
      key: randomId(),
      file,
      // Dropped/picked files: PDFs are documents, images are photos unless the caller says otherwise.
      kind: kind ?? (file.type === "application/pdf" ? "document" : "photo"),
      progress: 0,
    }));
    setUploads((list) => [...list, ...added]);
    added.forEach(start);
  }

  function retry(upload: Upload) {
    const fresh = { ...upload, progress: 0, error: undefined, retryable: undefined };
    patch(upload.key, fresh);
    start(fresh);
  }

  function confirmRemove(a: Attachment) {
    if (window.confirm(t`Remove ${ph({ filename: a.filename })}?`)) remove.mutate(a.id);
  }

  const [viewing, setViewing] = useState<number | null>(null); // the photo shown full screen
  const [cropping, setCropping] = useState<Attachment | null>(null); // the photo being cropped (PhotoCrop.tsx)
  // A photo just taken with the camera, shown to use, crop or retake before it's added (CapturedPhoto).
  const [taken, setTaken] = useState<{ file: File; kind: AttachmentKind } | null>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const scanInput = useRef<HTMLInputElement>(null);
  const reviewTaken = (kind: AttachmentKind) => (files: FileList) => {
    const [file] = files;
    // One image to look at; anything else (several picked, a PDF) goes straight up.
    if (files.length === 1 && file?.type.startsWith("image/")) setTaken({ file, kind });
    else addFiles(files, kind);
  };

  if (item.isError && (item.error as Error & { status?: number }).status === 404) {
    // Merged into another thing (Possible duplicates): that one is where it lives now.
    const into = ((item.error as Error & { details?: { mergedIntoId?: string } }).details)?.mergedIntoId;
    if (into) {
      return (
        <Shell title="">
          <div className="card">
            <div className="card-body items-center gap-3 text-center">
              <span className="icon-[tabler--arrow-merge] size-10 text-primary" />
              <h2 className="text-lg font-semibold"><Trans>This was merged into another</Trans></h2>
              <Trans><a className="btn btn-primary" href={itemHref(into)}>
                Open it
              </a></Trans>
            </div>
          </div>
        </Shell>
      );
    }
    return (
      <Shell title="">
        <NotFound what="item" wrap={false} />
      </Shell>
    );
  }
  if (item.isError) {
    return (
      <Shell title={t`Item`}>
        <div className="alert alert-soft alert-error">{item.error.message}</div>
      </Shell>
    );
  }
  if (!item.data) {
    return (
      <Shell title="">
        <div className="flex justify-center py-12">
          <span className="loading loading-spinner loading-lg text-primary" />
        </div>
      </Shell>
    );
  }

  const photos = attachments.data?.data.filter((a) => a.kind === "photo") ?? [];
  const documents = attachments.data?.data.filter((a) => a.kind === "document") ?? [];
  // Warranties, maintenance, repairs and documents show once there's something in them (or a chip opened one); until
  // then whoever can edit gets a chip in the row of small buttons, and viewers see nothing.
  const show = {
    warranties: (warranties.data?.data.length ?? 0) > 0 || isOpen("warranties"),
    maintenance: (tasks.data?.data.length ?? 0) > 0 || (canEdit && (suggestedTasks.data?.data.length ?? 0) > 0) || isOpen("maintenance"),
    repairs: (repairs.data?.data.length ?? 0) > 0 || isOpen("repairs"),
    documents: documents.length > 0,
    videos: (item.data.videos?.length ?? 0) > 0 || isOpen("videos"),
  };
  const editable = canEdit && !item.data.disposition;
  const offer = {
    warranties: editable && Boolean(warranties.data) && !show.warranties,
    maintenance: editable && Boolean(tasks.data && suggestedTasks.data) && !show.maintenance,
    repairs: editable && Boolean(repairs.data) && !show.repairs,
    documents: editable && Boolean(attachments.data) && !show.documents,
    videos: editable && !show.videos,
  };
  const details = [
    item.data.brand,
    item.data.model,
    item.data.valueCents != null ? money(item.data.valueCents, true) : null,
    item.data.quantity !== 1 ? t`${ph({ quantity: item.data.quantity })} of them` : null,
    item.data.condition && conditionPhrase(item.data.condition),
  ].filter(Boolean);
  const purchase = [
    item.data.purchaseDate &&
      t`Bought ${ph({ date: new Date(`${item.data.purchaseDate}T00:00:00`).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) })}`,
    item.data.purchasePriceCents != null && `for ${money(item.data.purchasePriceCents, true)}`,
  ]
    .filter(Boolean)
    .join(" ");

  // The uploader is open while there's nothing yet, something's uploading, or someone asked for it.
  const showUploader = addingFiles || uploads.length > 0 || (attachments.data?.data.length ?? 1) === 0;

  return (
    <Shell
      title={item.data.name}
      wide
      onSearch={() => window.dispatchEvent(new Event(ITEM_SEARCH_EVENT))}
      action={
        canEdit && (
          <button type="button" className="btn btn-soft btn-primary btn-sm shrink-0" aria-label={t`Edit`} onClick={() => setEditing(true)}>
            <span className="icon-[tabler--pencil] size-4" />
            {/* On a phone: the pencil alone (the bar has the bell and account too). */}
            <span className="max-sm:sr-only"><Trans>Edit</Trans></span>
          </button>
        )
      }
    >
      {editing && <ItemEditor item={item.data} householdId={householdId} onClose={() => setEditing(false)} />}
      {copying && (
        <ItemEditor
          item={item.data}
          householdId={householdId}
          copy={{
            origin: copying,
            // What "Add another like this" can bring along: not a done record's files (they're about this one).
            photos: attachments.data?.data.filter((a) => a.kind === "photo" && !a.doneId).length ?? 0,
            documents: attachments.data?.data.filter((a) => a.kind === "document" && !a.doneId).length ?? 0,
          }}
          onClose={() => setCopying(null)}
        />
      )}
      {mergingWith && <MergeWith householdId={householdId} item={item.data} onClose={() => setMergingWith(false)} />}
      {taggingIt && <ItemTagsDialog householdId={householdId} itemId={itemId} name={item.data.name} tags={item.data.tags} onClose={() => setTaggingIt(false)} />}
      {/* Search inside this item: its documents, photos' text, warranties, notes — and asking about it. */}
      {searching && <ItemSearch itemId={itemId} itemName={item.data.name} householdId={householdId} onClose={() => setSearching(false)} />}
      {/* ① Details */}
      {/* Sold, given away, lost…: what happened, and "Bring it back". */}
      <GoneBanner item={item.data} householdId={householdId} />
      {/* Nobody can find it: Found it / It's lost. */}
      <MissingBanner item={item.data} householdId={householdId} />
      {/* Packed with a kit, or "in the car": where it goes back, Put back. */}
      <AwayBanner item={item.data} householdId={householdId} />
      {/* Opened by scanning its barcode: several of the same share it, so the scan may have meant a new one. */}
      {scannedHere && editable && (
        <div className="alert alert-soft alert-info flex flex-wrap items-center gap-x-3 gap-y-2 py-2 text-sm" role="status">
          <span className="icon-[tabler--barcode] size-5 shrink-0" />
          <span className="grow"><Trans>Scanned. Is this a different one?</Trans></span>
          <button type="button" className="btn btn-primary btn-sm btn-wrap" onClick={() => (setScannedHere(false), setCopying("scan"))}>
            <span className="icon-[tabler--copy-plus] size-4" />
            <Trans>Add another</Trans>
          </button>
          <button type="button" className="btn btn-text btn-square btn-sm" aria-label={t`Dismiss`} onClick={() => setScannedHere(false)}>
            <span className="icon-[tabler--x] size-4" />
          </button>
        </div>
      )}
      {/* On a wide screen: the photos beside the details, as a product page shows them. */}
      <div className={`grid gap-6 ${photos.length ? "lg:grid-cols-2" : ""}`}>
      {photos.length > 0 && (
        <PhotoHero photos={photos} name={item.data.name} onOpen={setViewing} />
      )}
      <section className="card self-start">
        <div className="card-body gap-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-base-content flex items-center gap-2 text-xl font-semibold lg:text-2xl">
              {item.data.name}
              {item.data.favorite && <span className="icon-[tabler--star-filled] text-warning size-5" aria-label={t`Favourite`} />}
            </h1>
            {/* Its QR label (and any labels people brought), beside its name — like a room's. */}
            <LabelBadge target={{ itemId }} code={item.data.labelCode} ownLabels={item.data.ownLabels} name={item.data.name} householdId={householdId} barcode={item.data.barcode} />
            <CopyItemLink itemId={itemId} />
            <a href={itemSheetHref(itemId)} className="tap badge badge-soft gap-1 border border-dashed border-base-content/30 text-base-content/70">
              <span className="icon-[tabler--file-export] size-4 shrink-0" />
              <Trans>Print or export</Trans>
            </a>
          </div>
          {item.data.container && (
            <a href={itemHref(item.data.container.id)} className="tap link link-hover text-primary flex items-center gap-1 text-sm">
              <span className="icon-[tabler--package] size-4 shrink-0" />
              <Trans>In {ph({ name: item.data.container.name })}</Trans>
            </a>
          )}
          {item.data.locationId && item.data.place ? (
            <a href={placeHref(item.data.locationId)} className="tap link link-hover text-primary flex items-center gap-1 text-sm">
              <span className="icon-[tabler--map-pin] size-4 shrink-0" />
              {item.data.place}
            </a>
          ) : canEdit ? (
            <button type="button" className="tap link link-hover text-base-content/70 flex items-center gap-1 text-sm" onClick={() => setEditing(true)}>
              <span className="icon-[tabler--map-pin-question] size-4 shrink-0" />
              <Trans>Where is it kept? Add a place</Trans>
            </button>
          ) : null}
          <p className="text-base-content/70 text-sm">{details.join(" · ") || t`No details yet`}</p>
          {item.data.description && <p className="text-base-content/80 mt-1">{item.data.description}</p>}
          {item.data.serialNumber && (
            <p className="text-base-content/80 text-sm"><Trans>Serial: {ph({ serialNumber: item.data.serialNumber })}</Trans></p>
          )}
          {purchase && <p className="text-base-content/80 text-sm">{purchase}</p>}
          <ReturnLine returnBy={item.data.returnBy} gone={Boolean(item.data.disposition)} />
          {/* How long it should last and when it's likely due — an estimate. */}
          <LifespanLine lifespan={item.data.lifespan} />
          <ReplacedLine item={item.data} />
          {item.data.partOfItemId && <PartOfLine partOfItemId={item.data.partOfItemId} householdId={householdId} />}
          {item.data.heir && <p className="text-base-content/80 text-sm"><Trans>Goes to {ph({ heir: item.data.heir })}</Trans></p>}
          <Classification
            householdId={householdId}
            item={item.data}
            onAddTag={editable ? () => setTaggingIt(true) : undefined}
            fields={mergeFields(
              flattenCategories(categories.data ?? []).find((c) => c.id === item.data.categoryId)?.allFields ?? [],
              templates.data?.find((tpl) => tpl.id === item.data.templateId),
            )}
          />
          {item.data.notes && <p className="text-base-content/80 mt-2 whitespace-pre-line">{item.data.notes}</p>}
          {(() => {
            // Something kept stocked ("keep at least") can be looked for on Amazon until it has a product link.
            const search = item.data.minQuantity != null && !item.data.disposition && amazonSite ? amazonSearchUrl(item.data, amazonSite) : null;
            return (item.data.links?.length || search) ? <ItemLinks links={item.data.links ?? []} search={search} /> : null;
          })()}
          {item.data.homeAssistantUrl && (
            // Its device page in Home Assistant: controls, history, battery — Ferret only links there.
            <a href={item.data.homeAssistantUrl} target="_blank" rel="noreferrer" className="tap link link-hover text-primary flex items-center gap-1 self-start text-sm">
              <span className="icon-[tabler--smart-home] size-4 shrink-0" />
              <Trans>Open in Home Assistant</Trans>
            </a>
          )}
          {item.data.repairGuide && (
            // iFixit's page for its exact model: guides, parts, troubleshooting — Ferret only links there.
            <a href={item.data.repairGuide.url} target="_blank" rel="noreferrer" className="tap link link-hover text-primary flex items-center gap-1 self-start text-sm">
              <span className="icon-[tabler--tools] size-4 shrink-0" />
              <Trans>Repair guides on iFixit: {ph({ device: item.data.repairGuide.title })}</Trans>
            </a>
          )}
          {(() => {
            // Look for its manual on the Internet Archive: a search link only — the browser opens it, nothing leaves Ferret.
            const url = manualSearchUrl(item.data);
            return url ? (
              <a href={url} target="_blank" rel="noreferrer" className="tap link link-hover text-primary flex items-center gap-1 self-start text-sm">
                <span className="icon-[tabler--book] size-4 shrink-0" />
                <Trans>Look for its manual on archive.org</Trans>
              </a>
            ) : null;
          })()}
          <AddedLine item={item.data} />
          {editable && !item.data.wanted && (
            <button type="button" className="tap link link-hover text-primary flex items-center gap-1 self-start text-sm" onClick={() => setCopying("app")}>
              <span className="icon-[tabler--copy-plus] size-4 shrink-0" />
              <Trans>Have another one? Add another like this</Trans>
            </button>
          )}
          {canEdit && (
            // The same thing twice (added by hand, then imported from Home Assistant): merge it with the other one.
            <button type="button" className="tap link link-hover text-primary flex items-center gap-1 self-start text-sm" onClick={() => setMergingWith(true)}>
              <span className="icon-[tabler--arrow-merge] size-4 shrink-0" />
              <Trans>In Ferret twice? Merge with…</Trans>
            </button>
          )}
          <SeenLine item={item.data} householdId={householdId} />
          <div className="mt-2 flex flex-col gap-2">
            <CollectionBanner householdId={householdId} item={item.data} />
          </div>
        </div>
      </section>
      </div>

      {/* What the AI filled in by itself: until someone checks it. */}
      <AiFilledCard item={item.data} householdId={householdId} />
      <ReplacementCard item={item.data} householdId={householdId} place="top" askedHere={estimatedHere} />
      {/* A recall that matches it: before anything else. */}
      <RecallCard itemId={itemId} householdId={householdId} />
      <JumpLinks
        sections={[
          ["item-photos", t`Photos`, photos.length, true],
          ["item-warranties", t`Warranties`, warranties.data?.data.length ?? 0, show.warranties],
          ["item-maintenance", t`Maintenance`, tasks.data?.data.length ?? 0, show.maintenance],
          ["item-repairs", t`Repairs`, repairs.data?.data.length ?? 0, show.repairs],
          ["item-documents", t`Documents`, documents.length, show.documents],
          ["item-history", t`History`, 0, true],
        ]}
      />

      <CardDetails item={item.data} canEdit={canEdit} hasPhoto={photos.length > 0} />
      <CollectibleDetails item={item.data} canEdit={canEdit} hasPhoto={photos.length > 0} />
      <GradedCard item={item.data} canEdit={canEdit} />
      {!item.data.collectible && !item.data.card && <EnergyCard item={item.data} />}
      {!item.data.collectible && !item.data.card && <BikeIndexCard item={item.data} />}
      {!item.data.card && <DeviceSupport item={item.data} canEdit={canEdit} />}
      {canEdit && !item.data.card && !item.data.collectible && <ProductSuggestions item={item.data} householdId={householdId} />}
      {canEdit && <VehicleSuggestions item={item.data} householdId={householdId} />}
      {/* A book (ISBN or a book/comic): the person's own reading — viewers keep theirs too. */}
      <ReadingCard item={item.data} householdId={householdId} canEdit={canEdit} />
      {canEdit && (
        // What was dismissed, to bring back: the barcode's card and the files' suggestions, side by side (hidden when neither).
        <div className="-mt-2 flex flex-wrap gap-x-2 empty:hidden">
          {!item.data.card && !item.data.collectible && <ProductBringBack item={item.data} householdId={householdId} />}
          {attachments.data && (
            <SuggestionsBringBack
              householdId={householdId}
              item={item.data}
              attachments={attachments.data.data}
              warranties={warranties.data?.data ?? []}
              tasks={tasks.data?.data ?? []}
              onBringBack={(ids) => bringBack.mutate(ids)}
              busy={bringBack.isPending}
            />
          )}
        </div>
      )}
      <FuelEconomyCard item={item.data} canEdit={canEdit} />
      {canEdit && attachments.data && (
        <Suggestions
          householdId={householdId}
          item={item.data}
          attachments={attachments.data.data}
          warranties={warranties.data?.data ?? []}
          tasks={tasks.data?.data ?? []}
          onApply={(p) => applySuggestion.mutate(p)}
          onAddTask={(task) => addTask.mutate(task)}
          onAddWarranty={(w) => addWarranty.mutate(w)}
          onDismiss={(ids) => dismiss.mutate(ids)}
          busy={applySuggestion.isPending || dismiss.isPending || addWarranty.isPending || addTask.isPending}
        />
      )}
      {applySuggestion.isError && <div className="alert alert-soft alert-error">{applySuggestion.error.message}</div>}

      {/* A box: what's in it comes first. */}
      {item.data.isContainer && <BoxContents box={item.data} householdId={householdId} />}




      {attachments.isError && <div className="alert alert-soft alert-error">{attachments.error.message}</div>}
      {reanalyze.isError && <div className="alert alert-soft alert-error">{reanalyze.error.message}</div>}

      {/* ③ Photos */}
      <section id="item-photos" className="flex scroll-mt-20 flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <SectionTitle icon="icon-[tabler--photo]" title={t`Photos`} count={photos.length} />
          {canEdit && !showUploader && (
            <button type="button" className="btn btn-text btn-sm" onClick={() => setAddingFiles(true)}>
              <span className="icon-[tabler--plus] size-4" />
              <Trans>Add photos or documents</Trans>
            </button>
          )}
        </div>
        {/* ② The uploader: open when there's nothing yet, or when asked. */}
        {canEdit && showUploader && (
          <section className="flex flex-col gap-3" aria-label={t`Add photos and documents`}>
            <div className="grid grid-cols-2 gap-2">
              <PickerButton icon="icon-[tabler--camera]" label={t`Take photo`} accept="image/*" capture inputRef={cameraInput} onFiles={reviewTaken("photo")} />
              <PickerButton
                icon="icon-[tabler--receipt]"
                label={t`Scan document`}
                accept="image/*"
                capture
                inputRef={scanInput}
                onFiles={reviewTaken("document")}
              />
            </div>
            <DropZone onFiles={(f) => addFiles(f)} />
            {taken && (
              <CapturedPhoto
                file={taken.file}
                onUse={(file) => {
                  addFiles([file], taken.kind);
                  setTaken(null);
                }}
                onRetake={() => {
                  const input = taken.kind === "photo" ? cameraInput : scanInput;
                  setTaken(null);
                  input.current?.click();
                }}
                onClose={() => setTaken(null)}
              />
            )}
            {features?.fromWeb && <FromWeb itemId={itemId} householdId={householdId} onArrived={refreshAttachments} />}
            {features?.paperless && <PaperlessAttachButton householdId={householdId} itemId={itemId} onAttached={refreshAttachments} />}
            {uploads.length > 0 && (
              <ul className="flex flex-col gap-2">
                {uploads.map((u) => (
                  <UploadRow
                    key={u.key}
                    upload={u}
                    onRetry={() => retry(u)}
                    onDismiss={() => setUploads((list) => list.filter((x) => x.key !== u.key))}
                  />
                ))}
              </ul>
            )}
          </section>
        )}

        {photos.length === 0 ? (
          <p className="text-base-content/70 text-sm"><Trans>No photos yet. A photo makes it easy to recognise later.</Trans></p>
        ) : (
          // On a wide screen the big photo is up top, so these are a row of small tiles to manage them.
          <div className="grid grid-cols-3 gap-2 lg:grid-cols-6">
            {photos.map((p, i) => (
              <figure key={p.id} className={`relative ${i === 0 ? "col-span-2 row-span-2 lg:col-span-1 lg:row-span-1" : ""}`}>
                <button type="button" className="block size-full rounded-box focus-visible:outline-2 focus-visible:outline-primary" aria-label={t`Show ${ph({ filename: p.filename })} full screen`} onClick={() => setViewing(i)}>
                  <img
                    src={api.thumbnailUrl(p.id)}
                    alt={p.analysis?.description || `${item.data.name} — ${p.filename}`}
                    loading="lazy"
                    // A book's cover shows whole (it's tall); other photos fill the square.
                    className={`rounded-box bg-base-300 aspect-square h-full w-full ${isBookThing(item.data) ? "object-contain p-1" : "object-cover"}`}
                  />
                </button>
                {canEdit && (
                  <button
                    type="button"
                    className="btn btn-circle btn-sm absolute end-1.5 top-1.5 border-0 bg-base-100/85 text-base-content shadow-sm"
                    aria-label={t`Remove ${ph({ filename: p.filename })}`}
                    onClick={() => confirmRemove(p)}
                  >
                    <span className="icon-[tabler--trash] size-4" />
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    className="btn btn-circle btn-sm absolute start-1.5 top-1.5 border-0 bg-base-100/85 text-base-content shadow-sm"
                    aria-label={i === 0 ? t`Crop ${ph({ filename: p.filename })}` : t`Crop ${ph({ filename: p.filename })}, or make it the main photo`}
                    title={t`Crop, or make it the main photo`}
                    onClick={() => setCropping(p)}
                  >
                    <span className="icon-[tabler--crop] size-4" />
                  </button>
                )}
                {i === 0 && photos.length > 1 && (
                  <span className="badge badge-sm pointer-events-none absolute end-1.5 bottom-1.5 border-0 bg-base-100/90 text-base-content"><Trans>Main</Trans></span>
                )}
                <AnalysisBadge attachment={p} canRead={Boolean(features?.photoAi)} onRetry={canEdit ? () => reanalyze.mutate(p.id) : undefined} />
              </figure>
            ))}
          </div>
        )}
        {cropping && (
          <PhotoCrop
            photo={cropping}
            itemId={itemId}
            isMain={photos[0]?.id === cropping.id}
            onSaved={() => {
              void refreshAttachments();
              void qc.invalidateQueries({ queryKey: ["item", householdId, itemId] });
              void qc.invalidateQueries({ queryKey: ["items", householdId] });
            }}
            onClose={() => setCropping(null)}
          />
        )}
        {viewing !== null && (
          <PhotoViewer
            title={item.data.name}
            photos={photos.map((p) => ({ id: p.id, filename: p.filename, caption: p.analysis?.description, smallCopy: p.originalRemoved }))}
            start={viewing}
            onClose={() => setViewing(null)}
          />
        )}
      </section>
      {/* Small "Track stock / Add code / Lend…" buttons share a row (scrolling sideways if they must); any of them
          that's in use is a full-width card. */}
      <div className="flex flex-wrap gap-2 [&>section]:w-full">
      {/* Sections with nothing in them yet start here as chips (the section opens on tap). */}
      {offer.warranties && (
        <ChipButton icon="icon-[tabler--shield-check]" onClick={() => open("warranties")}>
          <Trans>Add a warranty</Trans>
        </ChipButton>
      )}
      {offer.maintenance && (
        <ChipButton icon="icon-[tabler--tool]" onClick={() => open("maintenance")}>
          <Trans>Maintenance</Trans>
        </ChipButton>
      )}
      {offer.repairs && (
        <ChipButton icon="icon-[tabler--hammer]" onClick={() => open("repairs")}>
          <Trans>Log a repair</Trans>
        </ChipButton>
      )}
      {offer.documents && (
        <ChipButton
          icon="icon-[tabler--files]"
          onClick={() => {
            setAddingFiles(true);
            document.getElementById("item-photos")?.scrollIntoView({ behavior: "smooth" });
          }}
        >
          <Trans>Add a document</Trans>
        </ChipButton>
      )}
      {offer.videos && (
        <ChipButton icon="icon-[tabler--brand-youtube]" onClick={() => open("videos")}>
          <Trans>How-to video</Trans>
        </ChipButton>
      )}
      <StockCard item={item.data} householdId={householdId} canEdit={canEdit && !item.data.disposition} />
      {/* Its bags, filters…: things of their own, with stock and where to buy them; and the ones its manual lists. */}
      <PartsCard item={item.data} householdId={householdId} canEdit={canEdit && !item.data.disposition} />
      <UsageCard item={item.data} householdId={householdId} canEdit={canEdit && !item.data.disposition} />
      {/* HomeKit / Matter setup codes: shown on request, with their QR for the Home app. */}
      <PairingCard itemId={itemId} householdId={householdId} canEdit={canEdit} />
      {!item.data.disposition && <LoanCard itemId={itemId} itemName={item.data.name} householdId={householdId} canEdit={canEdit} />}
      {/* How-to videos on the thing itself (task videos are in the task's dialog). */}
      {show.videos && <ItemVideos key={itemId} item={item.data} householdId={householdId} canEdit={editable} startAdding={isOpen("videos") && !item.data.videos?.length} />}
      </div>

      {claimDialog && (
        <ClaimDialog householdId={householdId} itemId={itemId} {...claimDialog} canEdit={canEdit} onClose={() => setClaimDialog(null)} />
      )}
      {show.warranties && (
      <div id="item-warranties" className="scroll-mt-20">
      <Warranties
        startAdding={isOpen("warranties")}
        warranties={warranties.data?.data ?? []}
        claims={claims.data?.data ?? []}
        onFileClaim={canEdit ? (warranty) => setClaimDialog({ warranty }) : undefined}
        onOpenClaim={(claim) => setClaimDialog({ claim })}
        purchaseDate={item.data.purchaseDate}
        onAdd={canEdit ? (w) => addWarranty.mutate(w) : undefined}
        onRemove={canEdit ? (w) => window.confirm(t`Remove this warranty?`) && removeWarranty.mutate(w.id) : undefined}
        busy={addWarranty.isPending || removeWarranty.isPending}
        error={addWarranty.error?.message ?? removeWarranty.error?.message}
      />
      </div>
      )}

      {show.maintenance && (
        <div id="item-maintenance" className="scroll-mt-20">
          <ItemMaintenance itemId={itemId} householdId={householdId} />
        </div>
      )}

      {show.repairs && (
        <div id="item-repairs" className="scroll-mt-20">
          <ItemRepairs item={item.data} householdId={householdId} startAdding={isOpen("repairs")} />
        </div>
      )}
      {/* Paid + maintenance + repairs − what it sold for, per year. */}
      <OwnershipCard itemId={itemId} householdId={householdId} lifespan={item.data.lifespan} />

      {/* ④ Documents */}
      {show.documents && (
      <section id="item-documents" className="flex scroll-mt-20 flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <SectionTitle icon="icon-[tabler--files]" title={t`Documents`} count={documents.length} />
          {canEdit && (
            <button
              type="button"
              className="btn btn-text btn-sm"
              onClick={() => {
                setAddingFiles(true);
                document.getElementById("item-photos")?.scrollIntoView({ behavior: "smooth" });
              }}
            >
              <span className="icon-[tabler--plus] size-4" />
              <Trans>Add</Trans>
            </button>
          )}
        </div>
        {documents.length === 0 ? (
          <p className="text-base-content/70 text-sm"><Trans>Receipts, manuals and warranties go here.</Trans></p>
        ) : (
          <ul className="flex flex-col gap-2">
            {documents.map((d) => (
              <li key={d.id} className="card">
                <div className="card-body flex-row items-center gap-3 p-3">
                  {/* A PDF's first page, once it's been drawn; else its icon. */}
                  {d.hasThumbnail ? (
                    <a href={api.attachmentUrl(d.id)} target="_blank" rel="noreferrer" className="shrink-0" aria-hidden tabIndex={-1}>
                      <img src={api.thumbnailUrl(d.id)} alt="" loading="lazy" className="h-14 w-11 rounded-field border border-base-content/10 bg-white object-cover object-top" />
                    </a>
                  ) : (
                    <FileIcon contentType={d.contentType} />
                  )}
                  <a
                    href={api.attachmentUrl(d.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="link link-hover min-w-0 flex-1"
                  >
                    <span className="text-base-content/80 block truncate text-sm font-medium">{d.filename}</span>
                    <span className="text-base-content/70 text-xs">
                      {d.originalRemoved ? t`Small copy only` : formatSize(d.size)}
                      {d.analysisStatus === "pending" && t` · Reading…`}
                      {d.analysisStatus === "failed" && t` · Couldn't read it`}
                    </span>
                  </a>
                  {canEdit && (d.analysisStatus === "failed" || (d.analysisStatus === "done" && !d.originalRemoved)) && (
                    <button
                      type="button"
                      className="btn btn-circle btn-text btn-sm"
                      aria-label={t`Read ${ph({ filename: d.filename })} again`}
                      title={t`Read it again`}
                      onClick={() => reanalyze.mutate(d.id)}
                    >
                      <span className="icon-[tabler--refresh] size-4" />
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      className="btn btn-circle btn-text btn-sm"
                      aria-label={t`Remove ${ph({ filename: d.filename })}`}
                      onClick={() => confirmRemove(d)}
                    >
                      <span className="icon-[tabler--trash] size-4" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      )}

      <div id="item-history" className="scroll-mt-20">
        <ItemHistory itemId={itemId} householdId={householdId} />
      </div>

      {/* Now and then: an estimate of what replacing it costs, what it's listed for on eBay, a listing to sell it. */}
      <div className="flex flex-col items-start gap-2 [&>section]:w-full [&>div]:w-full">
        <ReplacementCard item={item.data} householdId={householdId} place="bottom" askedHere={estimatedHere} onAsk={() => setEstimatedHere(true)} />
        {!item.data.collectible && !item.data.card && <MarketListingsCard thing={item.data} onRequest onSold={canEdit && !item.data.disposition ? () => setSelling(true) : undefined} />}
        {!item.data.disposition && <ListingButton item={item.data} householdId={householdId} className="btn btn-text btn-sm" />}
      </div>
      {selling && <GoneDialog item={item.data} householdId={householdId} onClose={() => setSelling(false)} />}
    </Shell>
  );
}

/**
 * "Added Oct 19, 2026 by Ann, from a spreadsheet (orders.csv)" — the "how" links to everything else added that way —
 * (when it was last seen is SeenLine's, beneath it).
 */
function AddedLine({ item: it }: { item: Pick<ItemListing, "createdAt" | "origin" | "originDetail" | "addedBy" | "roomScanId"> }) {
  const when = new Date(it.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  const detail = it.originDetail && it.originDetail !== "Home Assistant" ? ` (${it.originDetail})` : "";
  return (
    <p className="mt-2 text-xs text-base-content/70">
      <Trans>Added {when}</Trans>
      {it.addedBy ? t` by ${ph({ addedBy: it.addedBy })}` : ""}
      {it.origin && (
        <>
          {", "}
          <a href={addedHref(it.origin)} className="link link-hover tap" title={t`Everything added this way`}>
            {t(ORIGIN_HOW[it.origin])}
          </a>
          {detail}
        </>
      )}
      {it.roomScanId && (
        <>
          <Trans>{" · "}
          <a href={roomScanHref(it.roomScanId)} className="link link-hover tap">
            see the room photo
          </a></Trans>
        </>
      )}
    </p>
  );
}

/** "Return by Nov 30 — 5 days left", while the window is open (and it's still here). */
function ReturnLine({ returnBy, gone }: { returnBy: string | null | undefined; gone: boolean }) {
  if (!returnBy || gone) return null;
  const days = Math.round((Date.parse(`${returnBy}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / 86_400_000);
  if (days < 0) return null;
  const when = new Date(`${returnBy}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const left = days === 0 ? t`last day` : plural(days, { one: "# day left", other: "# days left" });
  return (
    <p className={`flex items-center gap-1 text-sm ${days <= 2 ? "text-warning" : "text-base-content/80"}`}>
      <span className="icon-[tabler--receipt-refund] size-4" />
      <Trans>Return by {when} — {left}</Trans>
    </p>
  );
}

/**
 * Copies this thing's address, to paste where it's useful: a password manager's entry for its login or Wi-Fi, a note,
 * a message to someone in the household. It opens for anyone signed in to this household, nobody else.
 */
function CopyItemLink({ itemId }: { itemId: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const label = copied ? t`Link copied` : failed ? t`Couldn't copy` : t`Copy link`;
  return (
    <button
      type="button"
      className="tap badge badge-soft gap-1 border border-dashed border-base-content/30 text-base-content/70"
      onClick={async () => {
        try {
          await copyText(`${window.location.origin}${window.location.pathname}${itemHref(itemId)}`);
          setCopied(true);
          setFailed(false);
        } catch {
          setFailed(true);
        }
        setTimeout(() => (setCopied(false), setFailed(false)), 2000);
      }}
    >
      <span className={`${copied ? "icon-[tabler--copy-check] text-success" : failed ? "icon-[tabler--alert-triangle] text-error" : "icon-[tabler--link]"} size-4 shrink-0`} />
      <span aria-live="polite">{label}</span>
    </button>
  );
}

/** A row of links down a long item page: Photos 3 · Warranties · Maintenance 1 · Documents 2 · History. */
function JumpLinks({ sections }: { sections: [id: string, label: string, count: number, shown: boolean][] }) {
  return (
    <nav aria-label={t`On this page`} className="-mx-1 flex gap-1 overflow-x-auto px-1">
      {sections.filter(([, , , shown]) => shown).map(([id, label, count]) => (
        <button
          key={id}
          type="button"
          className="btn btn-soft btn-sm shrink-0 gap-1"
          onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
        >
          {label}
          {count > 0 && <span className="badge badge-sm badge-primary badge-soft">{count}</span>}
        </button>
      ))}
    </nav>
  );
}

/** Category (a link to everything like it), the category's extra fields, and tags (links to their collections). */
function Classification({ item, fields, householdId, onAddTag }: { item: ItemListing; fields: CategoryField[]; householdId: string; onAddTag?: () => void }) {
  const values = fields.filter((f) => item.customFields?.[f.key] !== undefined && item.customFields?.[f.key] !== "");
  const collectionId = item.collectionId && !item.wanted ? item.collectionId : null;
  if (!item.categoryId && !item.tags.length && !values.length && !collectionId && !onAddTag) return null;
  return (
    <div className="mt-2 flex flex-col gap-2">
      {values.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
          {values.map((f) => (
            <div key={f.key} className="contents">
              <dt className="text-base-content/70">{f.label}</dt>
              <dd className="text-base-content/80">
                {String(item.customFields![f.key])}
                {f.unit ? ` ${f.unit}` : ""}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap gap-1.5">
        {item.categoryId && item.category && (
          <a href={categoryHref(item.categoryId)} className="tap badge badge-soft badge-secondary gap-1">
            <span className="icon-[tabler--category] size-3.5" />
            {item.category}
          </a>
        )}
        {collectionId && <CollectionBadge householdId={householdId} collectionId={collectionId} />}
        {item.tags.map((tag) => (
          <a key={tag} href={tagHref(tag)} className="tap badge badge-soft badge-primary gap-1">
            <span className="icon-[tabler--tag] size-3.5" />
            {tag}
          </a>
        ))}
        {onAddTag && (
          <button type="button" className="tap badge badge-outline badge-primary cursor-pointer gap-1" onClick={onAddTag} aria-label={item.tags.length ? t`Add or remove tags` : undefined}>
            <span className="icon-[tabler--plus] size-3.5" />
            {!item.tags.length && <Trans>Add a tag</Trans>}
          </button>
        )}
      </div>
    </div>
  );
}

function Shell({ title, action, wide, onSearch, children }: { title: string; action?: React.ReactNode; wide?: boolean; onSearch?: () => void; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-base-200">
      <TopBar title={title} back="#/" heading={false} search={onSearch} actions={action} />
      {/* An item's own page uses a wide screen (photos beside the details); the not-found and loading states don't. */}
      <main className={`mx-auto flex max-w-3xl flex-col gap-6 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] ${wide ? "lg:max-w-6xl" : ""}`}>
        {children}
      </main>
    </div>
  );
}

/** Wide screens: the photos big beside the details — one large, the others as thumbnails to switch to; a click shows it full screen. */
function PhotoHero({ photos, name, onOpen }: { photos: Attachment[]; name: string; onOpen: (index: number) => void }) {
  const [shown, setShown] = useState(0);
  const index = Math.min(shown, photos.length - 1);
  const photo = photos[index]!;
  const strip = useRef<HTMLDivElement>(null);
  const many = photos.length > 1;
  const go = (step: number) => setShown((index + step + photos.length) % photos.length);
  // The thumbnail of the photo shown stays in view as the arrows move through a long strip.
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [index]);
  const arrow = "btn btn-circle btn-sm absolute top-1/2 -translate-y-1/2 border-0 bg-base-100/85 text-base-content opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus-visible:opacity-100";
  return (
    <section
      className="flex min-w-0 flex-col gap-3 max-lg:hidden"
      aria-label={t`Photos`}
      // ← / → move through the photos while one of them has the keyboard.
      onKeyDown={(e) => {
        if (!many || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
        e.preventDefault();
        go(e.key === "ArrowLeft" ? -1 : 1);
      }}
    >
      <div className="group relative">
        <button
          type="button"
          className="relative block w-full overflow-hidden rounded-box bg-base-300 focus-visible:outline-2 focus-visible:outline-primary"
          aria-label={t`Show ${ph({ filename: photo.filename })} full screen`}
          onClick={() => onOpen(index)}
        >
          <img src={api.attachmentUrl(photo.id)} alt={photo.analysis?.description || name} className="aspect-4/3 w-full object-contain" />
          <span className="badge absolute end-3 bottom-3 gap-1 border-0 bg-base-100/85 text-base-content opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            <span className="icon-[tabler--zoom-in] size-4" />
            <Trans>Full screen</Trans>
          </span>
          {many && (
            <span className="badge absolute end-3 top-3 border-0 bg-base-100/85 text-base-content tabular-nums">
              {index + 1} / {photos.length}
            </span>
          )}
        </button>
        {many && (
          <>
            <button type="button" className={`${arrow} start-3`} aria-label={t`Previous photo`} onClick={() => go(-1)}>
              <span className="icon-[tabler--chevron-left] size-5 rtl:rotate-180" />
            </button>
            <button type="button" className={`${arrow} end-3`} aria-label={t`Next photo`} onClick={() => go(1)}>
              <span className="icon-[tabler--chevron-right] size-5 rtl:rotate-180" />
            </button>
          </>
        )}
      </div>
      {many && (
        // A strip of every photo, scrolling sideways when there are more than fit.
        <div ref={strip} className="flex snap-x gap-2 overflow-x-auto pb-1">
          {photos.map((p, i) => (
            <button
              key={p.id}
              type="button"
              data-index={i}
              aria-label={t`Show photo ${ph({ number: i + 1 })}`}
              aria-pressed={i === index}
              onClick={() => setShown(i)}
              className={`w-20 shrink-0 snap-start overflow-hidden rounded-field border-2 ${i === index ? "border-primary" : "border-transparent opacity-80 hover:opacity-100"}`}
            >
              <img src={api.thumbnailUrl(p.id)} alt="" loading="lazy" className="aspect-square w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/** Overlay on a photo tile while the vision model works on it, or if it couldn't. */
function AnalysisBadge({ attachment, onRetry, canRead }: { attachment: Attachment; onRetry?: () => void; canRead?: boolean }) {
  if (attachment.analysisStatus === "pending") {
    return (
      <span className="badge badge-soft badge-primary pointer-events-none absolute start-1.5 bottom-1.5 gap-1 bg-base-100/90">
        <span className="icon-[tabler--sparkles] size-3.5 animate-pulse" />
        <Trans>Analyzing</Trans>
      </span>
    );
  }
  if (attachment.analysisStatus === "failed" && onRetry) {
    return (
      <button
        type="button"
        className="badge badge-soft badge-error absolute start-1.5 bottom-1.5 gap-1 bg-base-100/90"
        onClick={onRetry}
        aria-label={t`Analysis failed for ${ph({ filename: attachment.filename })}. Try again`}
      >
        <span className="icon-[tabler--refresh] size-3.5" />
        <Trans>Retry</Trans>
      </button>
    );
  }
  // Read already (the model can look again: a better model since, or it got it wrong), or never read (added while AI
  // wasn't set up or the plan had none left). Not with only the small copy left.
  if ((attachment.analysisStatus === "done" || (!attachment.analysisStatus && canRead)) && onRetry && !attachment.originalRemoved) {
    return (
      <button
        type="button"
        className="btn btn-circle btn-sm absolute start-1.5 bottom-1.5 border-0 bg-base-100/85 text-base-content shadow-sm"
        onClick={onRetry}
        aria-label={attachment.analysisStatus ? t`Analyze ${ph({ filename: attachment.filename })} again` : t`Analyze ${ph({ filename: attachment.filename })}`}
        title={attachment.analysisStatus ? t`Analyze again` : t`Analyze`}
      >
        <span className="icon-[tabler--sparkles] size-4" />
      </button>
    );
  }
  return null;
}

/** The item page's sections that hide while empty. */
type OptionalSection = "warranties" | "maintenance" | "repairs" | "videos";

/** A small button in the row of optional cards (like "Track stock"). */
function ChipButton({ icon, onClick, children }: { icon: string; onClick: () => void; children: ReactNode }) {
  return (
    <div>
      <button type="button" className="btn btn-soft btn-secondary btn-sm" onClick={onClick}>
        <span className={`${icon} size-4`} />
        {children}
      </button>
    </div>
  );
}

function SectionTitle({ icon, title, count }: { icon: string; title: string; count: number }) {
  return (
    <h2 className="text-base-content flex items-center gap-2 font-semibold">
      <span className={`${icon} text-primary size-5`} />
      {title}
      {count > 0 && <span className="badge badge-soft badge-primary badge-sm">{count}</span>}
    </h2>
  );
}

/** A button that opens the file picker (or, with `capture`, the camera on phones). */
function PickerButton(props: {
  icon: string;
  label: string;
  accept: string;
  capture?: boolean;
  onFiles: (files: FileList) => void;
  /** To open it again from elsewhere ("Retake"). */
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const own = useRef<HTMLInputElement>(null);
  const input = props.inputRef ?? own;
  return (
    <>
      <button type="button" className="btn btn-soft btn-primary max-sm:h-auto max-sm:flex-col max-sm:gap-1 max-sm:py-3" onClick={() => input.current?.click()}>
        <span className={`${props.icon} size-5`} />
        {props.label}
      </button>
      <input
        ref={input}
        type="file"
        hidden
        accept={props.accept}
        capture={props.capture ? "environment" : undefined}
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          if (e.target.files?.length) props.onFiles(e.target.files);
          e.target.value = ""; // allow picking the same file again
        }}
      />
    </>
  );
}

/** Dashed drop area from Dashboard Modal 8: drag & drop on desktop, tap to choose on phones. */
function DropZone({ onFiles }: { onFiles: (files: FileList) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
  };
  return (
    <>
      <button
        type="button"
        className={`rounded-box flex w-full cursor-pointer flex-col items-center gap-2 border-2 border-dashed p-6 text-center transition-colors ${
          over ? "border-primary bg-primary/5" : "border-base-content/20 hover:border-primary/60"
        }`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <span className="icon-[tabler--upload] text-base-content size-8" />
        <span className="text-base-content font-semibold">
          <Trans><span className="hidden sm:inline">Drag & drop or </span>choose files</Trans>
        </span>
        <Trans><span className="text-base-content/70 text-sm">Photos (JPEG, PNG, WebP) or PDF documents</span></Trans>
      </button>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept={ANY_ACCEPT}
        onChange={(e) => {
          if (e.target.files?.length) onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}

/** Upload preview card from Dashboard Modal 8: icon, name, size, progress, retry/dismiss on error. */
function UploadRow({ upload, onRetry, onDismiss }: { upload: Upload; onRetry: () => void; onDismiss: () => void }) {
  const percent = Math.round(upload.progress * 100);
  return (
    <li className="rounded-box bg-base-100 p-3" aria-live="polite">
      <div className={`flex items-center gap-3 ${upload.error ? "" : "mb-2"}`}>
        {upload.error ? (
          <span className="rounded-box border-error/30 text-error flex size-9 shrink-0 items-center justify-center border">
            <span className="icon-[tabler--alert-circle] size-5" />
          </span>
        ) : (
          <FileIcon contentType={upload.file.type} />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-base-content/80 truncate text-sm font-medium">{upload.file.name}</p>
          {upload.error ? (
            <p className="text-error text-xs">{upload.error}</p>
          ) : (
            <p className="text-base-content/70 text-xs">
              {formatSize(upload.file.size)} · {upload.kind}
            </p>
          )}
        </div>
        {upload.error && (
          <>
            {upload.retryable && (
              <button type="button" className="btn btn-circle btn-text btn-sm" aria-label={t`Retry upload`} onClick={onRetry}>
                <span className="icon-[tabler--refresh] size-4" />
              </button>
            )}
            <button type="button" className="btn btn-circle btn-text btn-sm" aria-label={t`Dismiss`} onClick={onDismiss}>
              <span className="icon-[tabler--x] size-4" />
            </button>
          </>
        )}
      </div>
      {!upload.error && (
        <div className="flex items-center gap-3">
          <div
            className="progress h-2"
            role="progressbar"
            aria-label={t`Uploading ${ph({ name: upload.file.name })}`}
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="progress-bar progress-primary transition-all duration-300"
              style={{ width: `${percent}%` }}
            />
          </div>
          <span className="text-base-content w-10 text-end text-sm">{percent}%</span>
        </div>
      )}
    </li>
  );
}


