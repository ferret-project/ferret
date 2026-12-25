/**
 * Edit an item: every field, and where it's kept. Layout adapted from FlyonUI Pro
 * "Dashboard Modal 10" (update product): header bar, two-column field grid,
 * description, and Delete on the left of the footer.
 *
 * With `copy`, it adds another thing like this one instead (several of the same bought at once: each its own thing,
 * with its own serial number, place and photos) — the same details, minus what belongs to the one thing.
 */
import type { AttachmentSuggestions, CustomFieldValues, ItemListing, ItemPatch } from "@ferret/shared";
import { itemConditions } from "@ferret/shared/utils";
import { conditionWord } from "./lib/words";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";
import { ReadLabel } from "./ReadLabel";
import { api } from "./lib/api";
import { CategoryPicker, CustomFieldInputs, flattenCategories, TagInput, useCategories } from "./Catalog";
import { mergeFields, TemplatePicker, useTemplates } from "./Templates";
import { CollectionFields, type InCollection } from "./Collections";
import { type Choice, ItemPicker, PlacePicker } from "./Combobox";
import { usePlaces } from "./lib/places";
import { placeFromScan } from "./lib/scan-place";
import { Scanner } from "./Scanner";
import { DialogActions, Modal } from "./Modal";
import { type LinkDraft, LinksInput, linksToSave } from "./Links";
import { GoneDialog } from "./Gone";
import { navigateTo } from "./lib/navigate";
import { itemHref } from "./lib/route";
import { currencySymbol, toCents, centsToInput } from "./lib/money";
import { t, ph, plural } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";

export function ItemEditor({
  item,
  householdId,
  onClose,
  copy,
}: {
  item: ItemListing;
  householdId: string;
  onClose: () => void;
  /**
   * Add another like this one, saying how it was reached (its page, or a scan of its barcode), and how many photos and
   * documents it has to bring along (the same stored files, not new copies).
   */
  copy?: { origin: "app" | "scan"; photos?: number; documents?: number };
}) {
  const qc = useQueryClient();
  const places = usePlaces(householdId);
  // Copying: its photos and documents come along unless switched off (only offered when it has some).
  const [bringPhotos, setBringPhotos] = useState(true);
  const [bringDocuments, setBringDocuments] = useState(true);
  const bring: ("photo" | "document")[] = [
    ...(copy?.photos && bringPhotos ? (["photo"] as const) : []),
    ...(copy?.documents && bringDocuments ? (["document"] as const) : []),
  ];
  const add = useMutation({
    // What isn't in the form comes along too: what it's a part for, what its counter measures.
    mutationFn: (patch: ItemPatch) =>
      api.createItem({
        ...patch,
        name: patch.name!,
        partOfItemId: item.partOfItemId ?? null,
        usageUnit: item.usageUnit ?? null,
        origin: copy!.origin,
        ...(bring.length ? { copyFilesFrom: { itemId: item.id, kinds: bring } } : {}),
      }),
    onSuccess: (created) => {
      for (const key of ["items", "places", "categories", "tags", "overview", "attention"]) void qc.invalidateQueries({ queryKey: [key, householdId] });
      onClose();
      navigateTo(itemHref(created.id));
    },
  });
  const update = useMutation({
    mutationFn: (patch: ItemPatch) => api.updateItem(item.id, patch),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["item", householdId, item.id] }),
        qc.invalidateQueries({ queryKey: ["items", householdId] }),
        qc.invalidateQueries({ queryKey: ["places", householdId] }),
        qc.invalidateQueries({ queryKey: ["categories", householdId] }),
        qc.invalidateQueries({ queryKey: ["tags", householdId] }),
        qc.invalidateQueries({ queryKey: ["overview", householdId] }),
        qc.invalidateQueries({ queryKey: ["attention", householdId] }),
      ]);
      onClose();
    },
  });
  const save = copy ? add : update;
  const remove = useMutation({
    mutationFn: () => api.deleteItem(item.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["items", householdId] });
      void qc.invalidateQueries({ queryKey: ["places", householdId] });
      void qc.invalidateQueries({ queryKey: ["trash", householdId] });
      navigateTo("#/");
    },
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [going, setGoing] = useState(false);
  // Another one is usually somewhere else: its place starts empty.
  const [keptIn, setKeptIn] = useState<string | null>(copy ? null : (item.locationId ?? null));
  const [box, setBox] = useState<Choice | null>(!copy && item.container ? { id: item.container.id, label: item.container.name } : null);
  const [isBox, setIsBox] = useState(item.isContainer);
  // Kept in by scanning the shelf's (or box's) QR label.
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<{ ok: boolean; text: string } | null>(null);
  async function onScanned(code: string) {
    setScanning(false);
    try {
      const found = await placeFromScan(householdId, code);
      if (found.kind === "no") return setScanNote({ ok: false, text: found.message });
      if (found.kind === "box" && found.id === item.id && !copy) return setScanNote({ ok: false, text: t`That's this box's own label.` });
      if (found.kind === "place") {
        setBox(null);
        setKeptIn(found.id);
        setScanNote({ ok: true, text: t`Kept in ${ph({ place: found.path })}.` });
      } else {
        setBox({ id: found.id, label: found.name });
        setScanNote({ ok: true, text: t`In ${ph({ box: found.name })}.` });
      }
    } catch (err) {
      setScanNote({ ok: false, text: (err as Error).message });
    }
  }
  const [categoryId, setCategoryId] = useState<string | null>(item.categoryId ?? null);
  // "Read a label or receipt": what was filled in, and what differs from a field already filled (Use to take it).
  const form = useRef<HTMLFormElement>(null);
  const [readNote, setReadNote] = useState<string | null>(null);
  const [offers, setOffers] = useState<{ field: string; label: string; value: string; display: string }[]>([]);
  const inputOf = (name: string) => form.current?.elements.namedItem(name) as HTMLInputElement | null;
  function onRead(s: AttachmentSuggestions) {
    const read: { field: string; label: string; value?: string; display?: string }[] = [
      { field: "name", label: t`Name`, value: s.name },
      { field: "brand", label: t`Brand`, value: s.brand ?? undefined },
      { field: "model", label: t`Model`, value: s.model ?? undefined },
      { field: "serialNumber", label: t`Serial number`, value: s.serialNumber ?? undefined },
      { field: "barcode", label: t`Barcode`, value: s.barcode ?? undefined },
      { field: "purchaseDate", label: t`Bought on`, value: s.purchaseDate ?? undefined },
      { field: "returnBy", label: t`Return by`, value: s.returnBy ?? undefined },
      { field: "purchasePrice", label: t`Paid`, value: s.purchasePriceCents != null ? centsToInput(s.purchasePriceCents) : undefined, display: s.purchasePriceCents != null ? `${currencySymbol()}${centsToInput(s.purchasePriceCents)}` : undefined },
    ];
    const filled: string[] = [];
    const differ: typeof offers = [];
    for (const r of read) {
      const el = inputOf(r.field);
      if (!r.value || !el) continue;
      const now = el.value.trim();
      // A name only for a thing nobody named yet.
      if (!now || (r.field === "name" && now === "New item")) {
        el.value = r.value;
        filled.push(r.label.toLowerCase());
      } else if (now.toLowerCase() !== r.value.toLowerCase() && r.field !== "name") {
        differ.push({ field: r.field, label: r.label, value: r.value, display: r.display ?? r.value });
      }
    }
    if (s.categoryId && !categoryId && flattenCategories(categories.data ?? []).some((c) => c.id === s.categoryId)) {
      setCategoryId(s.categoryId);
      filled.push(t`category`);
    }
    setOffers(differ);
    setReadNote(filled.length ? t`Filled in from the photo: ${filled.join(", ")}. Check before saving.` : differ.length ? null : t`Nothing new to fill in from that photo.`);
  }
  const [tags, setTags] = useState<string[]>(item.tags ?? []);
  const [custom, setCustom] = useState<CustomFieldValues>(item.customFields ?? {});
  const [links, setLinks] = useState<LinkDraft[]>((item.links ?? []).map((l) => ({ url: l.url, label: l.label ?? "", selling: Boolean(l.selling) })));
  const [linkError, setLinkError] = useState(false);
  const categories = useCategories(householdId);
  const templates = useTemplates(householdId);
  const [templateId, setTemplateId] = useState<string | null>(item.templateId ?? null);
  const [inCollection, setInCollection] = useState<InCollection>({
    collectionId: item.collectionId ?? null,
    wanted: item.wanted ?? false,
    collectionNumber: item.collectionNumber ?? null,
    collectionLabel: item.collectionLabel ?? null,
  });
  // The chosen category's extra fields (its parents' included), then the template's.
  const fields = mergeFields(
    flattenCategories(categories.data ?? []).find((c) => c.id === categoryId)?.allFields ?? [],
    templates.data?.find((tpl) => tpl.id === templateId),
  );

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (name: string) => String(f.get(name) ?? "").trim() || null;
    const savedLinks = linksToSave(links);
    setLinkError(!savedLinks);
    if (!savedLinks) return;
    save.mutate({
      name: String(f.get("name")).trim(),
      brand: text("brand"),
      model: text("model"),
      serialNumber: text("serialNumber"),
      barcode: text("barcode"),
      quantity: Math.max(0, Number.parseInt(String(f.get("quantity")), 10) || 0),
      condition: (text("condition") as ItemPatch["condition"]) ?? null,
      purchaseDate: text("purchaseDate"),
      installedOn: text("installedOn"),
      returnBy: text("returnBy"),
      purchasePriceCents: toCents(f.get("purchasePrice")),
      valueCents: toCents(f.get("value")),
      replacementCents: toCents(f.get("replacement")),
      // Empty: its category's or the typical lifespan (lib/lifespans.ts).
      lifespanYears: Math.min(100, Number.parseInt(String(f.get("lifespanYears") ?? ""), 10)) || null,
      // In a box, it's wherever the box is (the server keeps that in step).
      ...(box ? { containerItemId: box.id } : { containerItemId: null, locationId: text("locationId") }),
      isContainer: isBox,
      favorite: f.get("favorite") === "on",
      categoryId,
      templateId,
      ...inCollection,
      tags,
      // Only the current category's and template's fields (a changed one drops the old ones).
      customFields: Object.fromEntries(Object.entries(custom).filter(([k]) => fields.some((field) => field.key === k))),
      heir: text("heir"),
      description: text("description"),
      notes: text("notes"),
      links: savedLinks,
    });
  }

  const busy = save.isPending || remove.isPending;
  return (
    <Modal id="edit-item" title={copy ? t`Add another ${ph({ name: item.name })}` : t`Edit ${ph({ name: item.name })}`} onClose={onClose}>
      <form ref={form} className="flex flex-col gap-6" onSubmit={onSubmit}>
        <div className="space-y-4">
          {copy && (
            <p className="text-sm text-base-content/70">
              <Trans>A new thing with the same details. Its serial number, place, notes and labels start empty.</Trans>
            </p>
          )}
          {copy && (copy.photos || copy.documents) ? (
            <div className="space-y-1">
              {copy.documents ? (
                <label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" className="switch switch-primary" checked={bringDocuments} onChange={(e) => setBringDocuments(e.target.checked)} />
                  <span className="label-text text-base">{plural(copy.documents, { one: "Bring its document along", other: "Bring its # documents along" })}</span>
                </label>
              ) : null}
              {copy.photos ? (
                <label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" className="switch switch-primary" checked={bringPhotos} onChange={(e) => setBringPhotos(e.target.checked)} />
                  <span className="label-text text-base">{plural(copy.photos, { one: "Bring its photo along", other: "Bring its # photos along" })}</span>
                </label>
              ) : null}
              <p className="text-sm text-base-content/70">
                <Trans>Both things show the same files, stored once, so they take no extra space.</Trans>
              </p>
            </div>
          ) : null}
          <Field label={t`Name`} name="name" defaultValue={item.name} required autoFocus maxLength={200} />

          <ItemPicker
            householdId={householdId}
            id="item-box"
            name="containerItemId"
            label={t`In a box`}
            value={box}
            onChange={setBox}
            noneLabel={t`Not in a box`}
            boxes
            exclude={[item.id]}
          />
          <div>
            {box ? (
              <p className="text-sm text-base-content/70"><Trans>It's wherever the box is</Trans>{item.container?.id === box.id && item.place ? ` (${item.place})` : ""}.</p>
            ) : (
              <PlacePicker
                householdId={householdId}
                id="item-locationId"
                name="locationId"
                label={t`Kept in`}
                value={keptIn}
                onChange={setKeptIn}
                noneLabel={t`No particular place`}
              />
            )}
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <button type="button" className="btn btn-soft btn-primary btn-sm" onClick={() => (setScanNote(null), setScanning(true))}>
                <span className="icon-[tabler--qrcode] size-4" />
                <Trans>Scan a place's or box's label</Trans>
              </button>
              {scanNote && (
                <span className={`text-sm ${scanNote.ok ? "text-success" : "text-error"}`} role="status">
                  {scanNote.text}
                </span>
              )}
            </div>
            {scanning && <Scanner onResult={(code) => void onScanned(code)} onClose={() => setScanning(false)} />}
            {places.data && places.data.properties.every((p) => p.locations.length === 0) && (
              <p className="helper-text">
                <Trans>No rooms yet — add them under <a className="link link-primary" href="#/places">Places</a></Trans>.
              </p>
            )}
          </div>

          <TemplatePicker
            householdId={householdId}
            value={templateId}
            onChange={(tpl) => {
              setTemplateId(tpl?.id ?? null);
              // A template's category and tags, where the thing has none yet.
              if (tpl?.categoryId && !categoryId) setCategoryId(tpl.categoryId);
              if (tpl?.tags.length && !tags.length) setTags(tpl.tags);
            }}
          />
          <CategoryPicker householdId={householdId} value={categoryId} onChange={setCategoryId} canCreate />
          <CustomFieldInputs fields={fields} values={custom} onChange={setCustom} />
          <CollectionFields householdId={householdId} {...inCollection} onChange={setInCollection} />
          <TagInput householdId={householdId} value={tags} onChange={setTags} />

          {!copy && (
            <div className="flex flex-col gap-2">
              <ReadLabel itemId={item.id} householdId={householdId} onRead={onRead} />
              {readNote && (
                <p className="text-sm text-success" role="status">
                  {readNote}
                </p>
              )}
              {offers.length > 0 && (
                <ul className="flex flex-col gap-1 rounded-box bg-base-200 p-2" aria-label={t`Also read from the photo`}>
                  {offers.map((o) => (
                    <li key={o.field} className="flex items-center gap-2 text-sm">
                      <span className="text-base-content/70 w-24 shrink-0">{o.label}</span>
                      <span className="min-w-0 flex-1 truncate font-medium">{o.display}</span>
                      <button
                        type="button"
                        className="btn btn-text btn-primary btn-xs"
                        onClick={() => {
                          const el = inputOf(o.field);
                          if (el) el.value = o.value;
                          setOffers((all) => all.filter((x) => x.field !== o.field));
                        }}
                      >
                        <Trans>Use</Trans>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <Field label={t`Brand`} name="brand" defaultValue={item.brand} maxLength={120} />
            <Field label={t`Model`} name="model" defaultValue={item.model} maxLength={120} />
            <Field label={t`Serial number`} name="serialNumber" defaultValue={copy ? null : item.serialNumber} maxLength={120} />
            <BarcodeField defaultValue={item.barcode} />
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Field label={t`Bought on`} name="purchaseDate" type="date" defaultValue={item.purchaseDate} />
            {/* Put in or first used (a water heater, what came with the house): its expected life counts from here. */}
            <Field label={t`Installed on`} name="installedOn" type="date" defaultValue={item.installedOn} />
            <Money label={t`Paid`} name="purchasePrice" cents={item.purchasePriceCents} />
            <Money label={t`Worth now`} name="value" cents={item.valueCents} />
            <Field label={t`Quantity`} name="quantity" type="number" min={0} defaultValue={copy ? "1" : String(item.quantity)} inputMode="numeric" />
            <Money label={t`To replace new`} name="replacement" cents={item.replacementCents} />
            <Field
              label={t`Lasts (years)`}
              name="lifespanYears"
              type="number"
              min={1}
              max={100}
              inputMode="numeric"
              defaultValue={item.lifespanYears != null ? String(item.lifespanYears) : null}
              // What it lasts if left empty: its category's, or the typical life for its kind.
              placeholder={item.lifespan && item.lifespan.source !== "item" ? t`${ph({ years: item.lifespan.years })} (typical)` : t`Typical`}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label-text" htmlFor="item-condition">
                <Trans>Condition</Trans>
              </label>
              <select id="item-condition" name="condition" className="select" defaultValue={item.condition ?? ""}>
                <option value="">{t`Not recorded`}</option>
                {itemConditions.map((c) => (
                  <option key={c} value={c}>
                    {conditionWord(c)}
                  </option>
                ))}
              </select>
            </div>
            <Field label={t`Goes to (heir)`} name="heir" defaultValue={copy ? null : item.heir} maxLength={120} placeholder={t`e.g. Sam`} />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Field label={t`Return by`} name="returnBy" type="date" defaultValue={item.returnBy} />
            <p className="self-end pb-2 text-xs text-base-content/70"><Trans>The store's last day to take it back — Ferret reminds you the week before.</Trans></p>
          </div>

          <div>
            <label className="label-text" htmlFor="item-description">
              <Trans>Description</Trans>
            </label>
            <textarea id="item-description" name="description" className="textarea" rows={2} defaultValue={item.description ?? ""} maxLength={5000} />
          </div>
          <div>
            <label className="label-text" htmlFor="item-notes">
              <Trans>Notes</Trans>
            </label>
            <textarea id="item-notes" name="notes" className="textarea" rows={3} defaultValue={copy ? "" : (item.notes ?? "")} maxLength={10000} />
          </div>
          <div>
            <LinksInput value={links} onChange={setLinks} />
            {linkError && <p className="mt-1 text-sm text-error"><Trans>Fix or remove the link that isn't a web address.</Trans></p>}
          </div>

          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" name="favorite" className="switch switch-primary" defaultChecked={!copy && item.favorite} />
            <Trans><span className="label-text text-base">Favourite</span></Trans>
          </label>
          <label className="flex min-h-11 items-start gap-3">
            <input type="checkbox" className="switch switch-primary mt-0.5" checked={isBox} onChange={(e) => setIsBox(e.target.checked)} />
            <span>
              <Trans><span className="label-text block text-base">This is a box, bin or case</span>
              <span className="text-sm text-base-content/70">Other things can go in it, and it can have a QR label.</span></Trans>
            </span>
          </label>
        </div>

        {(save.isError || remove.isError) && (
          <div className="alert alert-soft alert-error">{save.error?.message ?? remove.error?.message}</div>
        )}

        {/* Removing is kept apart from Save, at the end of the form. */}
        {!copy && <div className="flex flex-wrap items-center gap-3 border-t border-base-300 pt-4">
          {confirmDelete ? (
            <>
              <Trans><span className="text-sm text-base-content/80">Remove it? (Kept 30 days in Recently deleted.)</span></Trans>
              <button type="button" className="btn btn-error btn-sm" disabled={busy} onClick={() => remove.mutate()}>
                <Trans>Remove</Trans>
              </button>
              <button type="button" className="btn btn-text btn-sm" onClick={() => setConfirmDelete(false)}>
                <Trans>Keep</Trans>
              </button>
            </>
          ) : (
            <>
              {!item.disposition && (
                <button type="button" className="btn btn-text" onClick={() => setGoing(true)}>
                  <span className="icon-[tabler--history] size-5" />
                  <Trans>No longer have it?</Trans>
                </button>
              )}
              <button type="button" className="btn btn-text btn-error" onClick={() => setConfirmDelete(true)}>
                <span className="icon-[tabler--trash] size-5" />
                <Trans>Remove item</Trans>
              </button>
            </>
          )}
        </div>}
        {going && <GoneDialog item={item} householdId={householdId} onClose={() => setGoing(false)} onDone={onClose} />}

        <DialogActions>
          <button type="button" className="btn btn-secondary btn-soft" onClick={onClose}>
            <Trans>Cancel</Trans>
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {save.isPending && <span className="loading loading-spinner loading-sm" />}
            {copy ? <Trans>Add it</Trans> : <Trans>Save</Trans>}
          </button>
        </DialogActions>
      </form>
    </Modal>
  );
}

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "defaultValue"> & {
  label: string;
  name: string;
  defaultValue?: string | null;
};

function Field({ label, name, defaultValue, ...props }: InputProps) {
  return (
    <div>
      <label className="label-text" htmlFor={`item-${name}`}>
        {label}
      </label>
      <input id={`item-${name}`} name={name} className="input" defaultValue={defaultValue ?? ""} {...props} />
    </div>
  );
}

/** The Barcode field, with a button that scans it in (a product's code; a QR label isn't one). */
function BarcodeField({ defaultValue }: { defaultValue: string | null | undefined }) {
  const input = useRef<HTMLInputElement>(null);
  const [scanning, setScanning] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  function onScanned(code: string) {
    setScanning(false);
    const value = code.trim();
    if (!value || value.includes("://") || value.length > 64) return setNote(t`That's a label, not a product's barcode.`);
    setNote(null);
    if (input.current) input.current.value = value;
  }
  return (
    <div>
      <label className="label-text" htmlFor="item-barcode">
        <Trans>Barcode</Trans>
      </label>
      <div className="join w-full">
        <input id="item-barcode" ref={input} name="barcode" className="input join-item min-w-0 grow" defaultValue={defaultValue ?? ""} maxLength={64} inputMode="numeric" />
        <button type="button" className="btn btn-soft btn-primary join-item min-w-11" aria-label={t`Scan the barcode`} title={t`Scan the barcode`} onClick={() => (setNote(null), setScanning(true))}>
          <span className="icon-[tabler--barcode] size-5" />
        </button>
      </div>
      {note && <p className="helper-text text-error" role="status">{note}</p>}
      {scanning && <Scanner onResult={onScanned} onClose={() => setScanning(false)} />}
    </div>
  );
}

/** Dollars in the form, cents in the API. */
function Money({ label, name, cents }: { label: string; name: string; cents: number | null | undefined }) {
  return (
    <div>
      <label className="label-text" htmlFor={`item-${name}`}>
        {label}
      </label>
      <div className="input">
        <span className="my-auto me-1 text-base-content/70">{currencySymbol()}</span>
        <input
          id={`item-${name}`}
          name={name}
          className="grow"
          inputMode="decimal"
          pattern="[0-9]*[.,]?[0-9]{0,2}"
          defaultValue={centsToInput(cents)}
        />
      </div>
    </div>
  );
}

