/**
 * Boxes on their own page: what's inside (add, put in, take out). Boxes and
 * places show their QR label as a LabelBadge beside their name, which opens
 * LabelDialog to see, print, take off or provision one.
 */
import { lastSeenText } from "./lib/last-scanned";
import type { ItemListing, LabelTarget, OwnLabel } from "@ferret/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { barcodeVariants, isProductBarcode } from "@ferret/shared/utils";
import { type Choice, ItemPicker } from "./Combobox";
import { api } from "./lib/api";
import { useCanEdit } from "./lib/auth";
import { itemHref, printLabelsHref, scanRoomHref } from "./lib/route";
import { useRoomScanOn } from "./lib/room-scan";
import { QrCode, labelUrl } from "./Labels";
import { copyText } from "./lib/secure-context";
import { Modal } from "./Modal";
import { Scanner } from "./Scanner";
import { MoveHereButton } from "./MoveHere";
import { AddFromPhotos } from "./PhotoAdd";
import { t, ph } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";

export function BoxContents({ box, householdId }: { box: ItemListing; householdId: string }) {
  const qc = useQueryClient();
  const canEdit = useCanEdit(householdId);
  const roomScanOn = useRoomScanOn(householdId);
  const contents = useQuery({
    queryKey: ["items", householdId, "in", box.id],
    queryFn: () => api.listItems("", { containerItemId: box.id, limit: 200 }),
  });
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["items", householdId] }),
      qc.invalidateQueries({ queryKey: ["item", householdId] }),
      qc.invalidateQueries({ queryKey: ["places", householdId] }),
    ]);
  const add = useMutation({ mutationFn: (name: string) => api.createItem({ name, containerItemId: box.id }), onSuccess: refresh });
  const putIn = useMutation({ mutationFn: (id: string) => api.updateItem(id, { containerItemId: box.id }), onSuccess: refresh });
  const takeOut = useMutation({ mutationFn: (id: string) => api.updateItem(id, { containerItemId: null }), onSuccess: refresh });
  const [picked, setPicked] = useState<Choice | null>(null);
  const error = add.error ?? putIn.error ?? takeOut.error;

  function onAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get("name")).trim();
    if (name) add.mutate(name, { onSuccess: () => form.reset() });
  }

  const list = contents.data?.data ?? [];
  return (
    <section className="flex flex-col gap-3" aria-labelledby="box-contents">
      <h2 id="box-contents" className="flex items-center gap-2 font-semibold text-base-content">
        <span className="icon-[tabler--package] size-5 text-primary" />
        <Trans>Inside</Trans>
        {list.length > 0 && <span className="badge badge-soft badge-primary badge-sm">{list.length}</span>}
      </h2>

      {canEdit && (
        <div className="card">
          <div className="card-body gap-3 p-4">
            <form className="flex flex-wrap gap-2" onSubmit={onAdd}>
              <input name="name" className="input min-w-40 flex-1" placeholder={t`Add to ${ph({ name: box.name })}…`} required />
              <button className="btn btn-primary" disabled={add.isPending}>
                <Trans>Add</Trans>
              </button>
              <AddFromPhotos householdId={householdId} containerItemId={box.id} />
              <MoveHereButton target={{ boxId: box.id, name: box.name }} className="btn btn-soft btn-primary btn-wrap" />
              {roomScanOn && (
                <a href={scanRoomHref({ containerItemId: box.id })} className="btn btn-soft btn-primary btn-wrap">
                  <span className="icon-[tabler--scan-eye] size-5" />
                  <Trans>Scan what's inside</Trans>
                </a>
              )}
            </form>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <ItemPicker
                  householdId={householdId}
                  id="put-in"
                  name="putIn"
                  label={t`Or put something already in Ferret in it`}
                  value={picked}
                  onChange={setPicked}
                  exclude={[box.id, ...list.map((i) => i.id)]}
                />
              </div>
              <button
                type="button"
                className="btn btn-soft btn-primary"
                disabled={!picked || putIn.isPending}
                onClick={() => picked && putIn.mutate(picked.id, { onSuccess: () => setPicked(null) })}
              >
                <Trans>Put in</Trans>
              </button>
            </div>
            {error && <div className="alert alert-soft alert-error text-sm">{error.message}</div>}
          </div>
        </div>
      )}

      {list.length === 0 ? (
        <p className="text-sm text-base-content/70"><Trans>Empty.</Trans></p>
      ) : (
        <ul className="card divide-y divide-base-content/10">
          {list.map((it) => (
            <li key={it.id} className="flex items-center gap-3 px-4 py-2">
              <a href={itemHref(it.id)} className="flex min-w-0 flex-1 items-center gap-3">
                {it.photoId ? (
                  <img src={api.thumbnailUrl(it.photoId)} alt="" loading="lazy" className="size-10 shrink-0 rounded-field object-cover" />
                ) : (
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-field bg-base-200 text-base-content/40">
                    <span className={`${it.isContainer ? "icon-[tabler--package]" : "icon-[tabler--box]"} size-5`} />
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate text-base-content">{it.name}</span>
                  <span className="block truncate text-xs text-base-content/70">
                    {[
                      it.isContainer ? t`${ph({ contents: it.contents })} inside` : [it.brand, it.quantity !== 1 ? `×${it.quantity}` : null].filter(Boolean).join(" · "),
                      lastSeenText(it.lastSeen, true),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </a>
              {canEdit && (
                <button type="button" className="btn btn-text btn-sm" disabled={takeOut.isPending} onClick={() => takeOut.mutate(it.id)}>
                  <Trans>Take out</Trans>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * An item's, box's or place's QR label as a small badge beside its name ("▦ EWAWS7"), or "+ QR label" for editors when
 * it has none. An item with only a label someone brought (an asset tag) shows that. Tapping it opens LabelDialog to
 * see, print, take off or provision one — a new label, a blank one you've printed, or any sticker you already have.
 */
export function LabelBadge({
  target,
  code,
  ownLabels = [],
  name,
  householdId,
  barcode = null,
}: {
  target: LabelTarget;
  code: string | null;
  ownLabels?: OwnLabel[];
  name: string;
  householdId: string;
  /** A thing's barcode field: a product code given as a label is offered as its barcode instead. */
  barcode?: string | null;
}) {
  const canEdit = useCanEdit(householdId);
  const [open, setOpen] = useState(false);
  const shown = code ?? ownLabels[0]?.code ?? null;
  if (!shown && !canEdit) return null;
  return (
    <>
      <button
        type="button"
        className={`tap badge badge-soft max-w-48 gap-1 font-mono ${shown ? "badge-primary" : "border border-dashed border-base-content/30 font-sans text-base-content/70"}`}
        onClick={() => setOpen(true)}
        aria-label={shown ? t`Label ${shown} — show, print or change` : t`Give ${name} a QR label`}
      >
        <span className={`${code ? "icon-[tabler--qrcode]" : shown ? "icon-[tabler--tag]" : "icon-[tabler--plus]"} size-4 shrink-0`} />
        <span className="truncate">{shown ?? t`QR label`}</span>
      </button>
      {open && (
        <LabelDialog target={target} code={code} ownLabels={ownLabels} name={name} householdId={householdId} barcode={barcode} canEdit={canEdit} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

/**
 * Copies the label's link, to write onto an NFC sticker with a phone's NFC app: tapping the sticker then opens the
 * same thing the QR code does (iPhones read link tags without an app; web pages can't read NFC there).
 */
function CopyNfcLink({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-soft"
      onClick={async () => {
        await copyText(labelUrl(code));
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      <span className={`${copied ? "icon-[tabler--copy-check] text-success" : "icon-[tabler--nfc]"} size-5`} />
      {copied ? t`Link copied` : t`Copy link for an NFC tag`}
    </button>
  );
}

/** "Already on Tent" — with a link to it, when the server says which. */
function InUse({ error }: { error: Error & { details?: unknown } }) {
  const holder = error.details as { itemId?: string; name?: string } | undefined;
  return (
    <p className="text-sm text-error">
      {error.message}
      {holder?.itemId && (
        <>
          {" "}
          <Trans>— <a href={itemHref(holder.itemId)} className="link tap">open {ph({ name: holder.name ?? t`it` })}</a></Trans>
        </>
      )}
    </p>
  );
}

/**
 * "That's a product barcode": the code printed on every box of the product belongs in the thing's Barcode field, where
 * lookups use it; a label is a code for this one thing. Saving it as the barcode is the first choice.
 */
function ProductCode(props: {
  code: string;
  name: string;
  barcode: string | null;
  saving: boolean;
  onBarcode: () => void;
  onLabel: () => void;
  onCancel: () => void;
}) {
  const { code, name, barcode, saving } = props;
  const digits = code.replace(/\D/g, "");
  const already = barcode != null && barcodeVariants(barcode).some((b) => barcodeVariants(digits).includes(b));
  return (
    <div className="flex flex-col gap-2 rounded-box bg-base-200 p-3 text-sm" role="status">
      <p className="text-base-content">
        {already ? (
          <Trans><span className="font-mono">{digits}</span> is already {name}'s barcode — scanning it opens {name}. A label is only needed for a code that belongs to this one thing, like an asset tag.</Trans>
        ) : (
          <Trans><span className="font-mono">{digits}</span> looks like a product barcode, the one printed on every box of it. Saved as {name}'s barcode, Ferret can look the product up with it, and scanning it opens {name}.</Trans>
        )}
      </p>
      {!already && barcode && (
        <p className="text-base-content/70"><Trans>It replaces the barcode it has now, <span className="font-mono">{barcode}</span>.</Trans></p>
      )}
      <div className="flex flex-wrap gap-2">
        {!already && (
          <button type="button" className="btn btn-primary" disabled={saving} onClick={props.onBarcode}>
            <Trans>Save as its barcode</Trans>
          </button>
        )}
        <button type="button" className="btn btn-soft" disabled={saving} onClick={props.onLabel}>
          <Trans>Use it as a label anyway</Trans>
        </button>
        <button type="button" className="btn btn-text" onClick={props.onCancel}>
          <Trans>Cancel</Trans>
        </button>
      </div>
    </div>
  );
}

function LabelDialog(props: {
  target: LabelTarget;
  code: string | null;
  ownLabels: OwnLabel[];
  name: string;
  householdId: string;
  barcode: string | null;
  canEdit: boolean;
  onClose: () => void;
}) {
  const { target, name, householdId, canEdit, onClose } = props;
  const qc = useQueryClient();
  // The label shown: the one it had, or one just made or attached here.
  const [code, setCode] = useState(props.code);
  const [own, setOwn] = useState(props.ownLabels);
  const [confirmOff, setConfirmOff] = useState(false);
  const [removing, setRemoving] = useState<OwnLabel | null>(null);
  const [scanning, setScanning] = useState(false);
  // A maker's product code given as a label: asked first whether it's the thing's barcode instead.
  const [product, setProduct] = useState<{ code: string; reset?: () => void } | null>(null);
  const [barcode, setBarcode] = useState(props.barcode);
  const refresh = () =>
    Promise.all([["labels"], ["items"], ["item"]].map((key) => qc.invalidateQueries({ queryKey: [...key, householdId] })));
  const make = useMutation({
    mutationFn: () => api.labelFor(target),
    onSuccess: (l) => {
      setCode(l.code);
      return refresh();
    },
  });
  const attach = useMutation({
    mutationFn: (typed: string) => api.attachLabel(typed, target),
    onSuccess: (r) => {
      if ("label" in r) setCode(r.label.code);
      else setOwn((o) => (o.some((x) => x.id === r.ownLabel.id) ? o : [...o, r.ownLabel]));
      return refresh();
    },
  });
  const saveBarcode = useMutation({
    mutationFn: (digits: string) => api.updateItem(target.itemId!, { barcode: digits }),
    onSuccess: (it) => {
      setBarcode(it.barcode ?? null);
      product?.reset?.();
      setProduct(null);
      return refresh();
    },
  });
  /** Use a code as a label — unless, on a thing, it's a product barcode: then ask first. */
  function offer(typed: string, reset?: () => void) {
    if (target.itemId && isProductBarcode(typed)) {
      attach.reset();
      saveBarcode.reset();
      setProduct({ code: typed, reset });
      return;
    }
    attach.mutate(typed, { onSuccess: reset });
  }

  const takeOff = useMutation({
    mutationFn: () => api.clearLabel(code!),
    onSuccess: () => {
      setCode(null);
      setConfirmOff(false);
      return refresh();
    },
  });
  const removeOwn = useMutation({
    mutationFn: (l: OwnLabel) => api.removeOwnLabel(l.id),
    onSuccess: (_, l) => {
      setOwn((o) => o.filter((x) => x.id !== l.id));
      setRemoving(null);
      return refresh();
    },
  });

  function onAttach(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const typed = String(new FormData(form).get("code")).trim();
    if (typed) offer(typed, () => form.reset());
  }

  if (scanning) {
    return (
      <Scanner
        onClose={() => setScanning(false)}
        onResult={(scanned) => {
          setScanning(false);
          offer(scanned);
        }}
      />
    );
  }

  const forItem = Boolean(target.itemId);
  const useOne = canEdit && (
    <form className="flex flex-col gap-2" onSubmit={onAttach}>
      <label className="label-text" htmlFor="blank-code">
        {forItem ? t`Use a label you already have — a blank one you've printed, or an asset tag or sticker` : t`Use a blank label you've printed — type its code`}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="blank-code"
          name="code"
          className="input min-w-0 grow basis-40 font-mono"
          placeholder={forItem ? t`e.g. 7HQ2MX or ASSET-0042` : t`e.g. 7HQ2MX`}
          maxLength={500}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          required
        />
        <button type="submit" className="btn btn-soft btn-primary" disabled={attach.isPending}>
          <Trans>Use it</Trans>
        </button>
        <button type="button" className="btn btn-soft" onClick={() => setScanning(true)}>
          <span className="icon-[tabler--scan] size-5" />
          <Trans>Scan it</Trans>
        </button>
      </div>
      {product && <ProductCode code={product.code} name={name} barcode={barcode} saving={saveBarcode.isPending || attach.isPending}
        onBarcode={() => saveBarcode.mutate(product.code.replace(/\D/g, ""))}
        onLabel={() => attach.mutate(product.code, { onSuccess: () => { product.reset?.(); setProduct(null); } })}
        onCancel={() => setProduct(null)} />}
      {saveBarcode.isError && <p className="text-sm text-error">{saveBarcode.error.message}</p>}
      {attach.isError && <InUse error={attach.error} />}
    </form>
  );

  return (
    <Modal id="qr-label" title={t`Labels · ${name}`} onClose={onClose}>
      <div className="flex flex-col gap-5">
        {code ? (
          <div className="flex flex-col items-center gap-4 text-center">
            <QrCode value={labelUrl(code)} className="size-48 rounded-box border border-base-content/10 p-2" />
            <div>
              <p className="font-mono text-2xl font-bold tracking-wider text-base-content">{code}</p>
              <p className="text-sm text-base-content/70"><Trans>Scan it with the camera to open {name}. Printing it again always gives the same code.</Trans></p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <a href={printLabelsHref([code])} className="btn btn-primary">
                <span className="icon-[tabler--printer] size-5" />
                <Trans>Print</Trans>
              </a>
              <CopyNfcLink code={code} />
              {canEdit && !confirmOff && (
                <button type="button" className="btn btn-text btn-error" onClick={() => setConfirmOff(true)}>
                  <Trans>Take label off</Trans>
                </button>
              )}
            </div>
            <a href="/docs/guide/labels.html#nfc-tags" className="link tap -mt-2 text-sm text-base-content/70">
              <Trans>How NFC tags work</Trans>
            </a>
            {confirmOff && (
              <div className="flex flex-col items-center gap-2 rounded-box bg-base-200 p-3 text-sm">
                <p><Trans>A printed {code} will stop opening {name} (it becomes a blank label you can use somewhere else).</Trans></p>
                <div className="flex gap-2">
                  <button type="button" className="btn btn-error btn-sm" disabled={takeOff.isPending} onClick={() => takeOff.mutate()}>
                    <Trans>Take it off</Trans>
                  </button>
                  <button type="button" className="btn btn-text btn-sm" onClick={() => setConfirmOff(false)}>
                    <Trans>Keep</Trans>
                  </button>
                </div>
              </div>
            )}
            {takeOff.isError && <p className="text-sm text-error">{takeOff.error.message}</p>}
          </div>
        ) : (
          <>
            <p className="text-base-content/70">
              {target.locationId ? (
                <Trans>Stick a QR label on {name}: scanning it with a phone's camera opens {name} in Ferret, with everything kept there.</Trans>
              ) : (
                <Trans>Stick a QR label on {name}: scanning it with a phone's camera opens {name} in Ferret.</Trans>
              )}
            </p>
            {canEdit && (
              <button type="button" className="btn btn-primary" disabled={make.isPending} onClick={() => make.mutate()}>
                {make.isPending ? <span className="loading loading-spinner loading-sm" /> : <span className="icon-[tabler--qrcode] size-5" />}
                <Trans>Make a new label</Trans>
              </button>
            )}
            {make.isError && <p className="text-sm text-error">{make.error.message}</p>}
          </>
        )}

        {own.length > 0 && (
          <section className="flex flex-col gap-2" aria-labelledby="own-labels">
            <h3 id="own-labels" className="text-sm font-medium text-base-content">
              <Trans>Its own labels</Trans>
            </h3>
            <ul className="flex flex-col gap-1">
              {own.map((l) => (
                <li key={l.id} className="flex items-center gap-2 rounded-field bg-base-200 px-3 py-1">
                  <span className="icon-[tabler--tag] size-4 shrink-0 text-base-content/70" />
                  <span className="min-w-0 grow truncate font-mono text-sm">{l.code}</span>
                  {canEdit &&
                    (removing?.id === l.id ? (
                      <span className="flex shrink-0 gap-1">
                        <button type="button" className="btn btn-error btn-xs" disabled={removeOwn.isPending} onClick={() => removeOwn.mutate(l)}>
                          <Trans>Take off</Trans>
                        </button>
                        <button type="button" className="btn btn-text btn-xs" onClick={() => setRemoving(null)}>
                          <Trans>Keep</Trans>
                        </button>
                      </span>
                    ) : (
                      <button type="button" className="btn btn-text btn-xs" aria-label={t`Take label ${ph({ code: l.code })} off`} onClick={() => setRemoving(l)}>
                        <Trans>Take off</Trans>
                      </button>
                    ))}
                </li>
              ))}
            </ul>
            <p className="text-xs text-base-content/70"><Trans>Scanning one of these opens {name} too.</Trans></p>
            {removeOwn.isError && <p className="text-sm text-error">{removeOwn.error.message}</p>}
          </section>
        )}

        {canEdit && (!code || forItem) && (
          <>
            <div className="divider my-0 text-xs text-base-content/70">{code ? "also" : "or"}</div>
            {useOne}
          </>
        )}
      </div>
    </Modal>
  );
}
