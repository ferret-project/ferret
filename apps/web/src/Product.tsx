/**
 * "From the barcode": what the online product database says about an item's
 * barcode — name, brand, model, a typical price, and its photos — offered with
 * Apply / "Use this photo" (nothing changes until someone taps). Same look as
 * the Suggestions card.
 */
import type { ItemListing, ItemPatch } from "@ferret/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "./lib/api";
import { foreignMoneyText, inHousehold, useRates } from "./lib/foreign-money";
import { t, ph } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";

/** The server's "already one of its photos". */
const alreadyThere = (err: unknown) => (err as { status?: number } | null)?.status === 409;

export function ProductSuggestions({ item, householdId }: { item: ItemListing; householdId: string }) {
  const qc = useQueryClient();
  const key = ["product", householdId, item.id, item.barcode];
  const product = useQuery({
    queryKey: key,
    queryFn: () => api.itemProduct(item.id),
    enabled: Boolean(item.barcode),
    // The lookup runs in the background: check back while it does.
    refetchInterval: (q) => (q.state.data?.status === "pending" ? 3000 : false),
  });
  const rates = useRates();
  // Older photos from this card are matched to its images in the background (once): look again shortly after.
  const found = product.data?.status === "found";
  useEffect(() => {
    if (!found) return;
    const again = setTimeout(() => void qc.invalidateQueries({ queryKey: key }), 5000);
    return () => clearTimeout(again);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found, item.id]);
  const refreshItem = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["item", householdId, item.id] }),
      qc.invalidateQueries({ queryKey: ["items", householdId] }),
    ]);
  const apply = useMutation({ mutationFn: (patch: ItemPatch) => api.updateItem(item.id, patch), onSuccess: refreshItem });
  const [usingPhoto, setUsingPhoto] = useState<number | null>(null);
  /** The photos as a big grid, every one of them, instead of a row of small ones. */
  const [big, setBig] = useState(false);
  /** Covers added from here (or already among its photos): shown ticked, and not added twice. */
  const [added, setAdded] = useState<string[]>([]);
  const photo = useMutation({
    mutationFn: (index: number) => api.useProductPhoto(item.id, index),
    onMutate: (index) => setUsingPhoto(index),
    onSettled: () => setUsingPhoto(null),
    onSuccess: (_, index) => {
      setAdded((a) => [...a, p!.images[index]!]);
      return qc.invalidateQueries({ queryKey: ["attachments", householdId, item.id] });
    },
    onError: (err, index) => {
      // Already one of its photos: say so with the tick, not an error.
      if (alreadyThere(err)) setAdded((a) => [...a, p!.images[index]!]);
    },
  });
  const dismiss = useMutation({ mutationFn: () => api.dismissProduct(item.id), onSuccess: () => qc.invalidateQueries({ queryKey: key }) });

  if (product.data?.status === "pending") {
    return (
      <p className="flex items-center gap-2 text-sm text-base-content/70">
        <span className="loading loading-spinner loading-xs text-primary" />
        <Trans>Looking up barcode {ph({ barcode: item.barcode ?? "" })}…</Trans>
      </p>
    );
  }
  // Dismissed: the way back is ProductBringBack, placed further down the page.
  if (product.data?.status === "dismissed") return null;
  const p = product.data?.status === "found" ? product.data.product : undefined;
  if (!p) return null;
  const isAdded = (src: string) => added.includes(src) || Boolean(product.data?.added?.includes(src));

  // A book's blurb (merged from the book sources, lib/books.ts) before its edition's pages, publisher and year.
  const about = [p.book?.synopsis, p.description].filter(Boolean).join("\n\n") || null;
  const worth = p.typicalPriceCents ? inHousehold(p.typicalPriceCents, p.currency ?? "USD", rates) : null;
  const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
  const rows: { label: string; display: string; patch: ItemPatch }[] = [
    !same(item.name, p.title) && { label: t`Name`, display: p.title, patch: { name: p.title } },
    // A book's "brand" is its author (Open Library, by ISBN); a record's, its artist (MusicBrainz).
    p.brand && !same(item.brand, p.brand) && { label: p.kind === "book" ? t`Author` : p.kind === "music" ? t`Artist` : t`Brand`, display: p.brand, patch: { brand: p.brand } },
    p.model && !same(item.model, p.model) && { label: t`Model`, display: p.model, patch: { model: p.model } },
    // The database's price is in its own currency (UPCitemdb: US dollars): offered only when it can be the household's.
    worth && item.valueCents == null && { label: t`Worth`, display: t`${ph({ price: foreignMoneyText(p.typicalPriceCents!, p.currency ?? "USD", rates) })} (typical price)`, patch: { valueCents: worth.cents } },
    about && !item.description && { label: t`About`, display: about, patch: { description: about } },
  ].filter(Boolean) as { label: string; display: string; patch: ItemPatch }[];
  if (!rows.length && !p.images.length) return null;
  const busy = apply.isPending || photo.isPending || dismiss.isPending;

  return (
    <section className="card border border-primary/20" aria-label={t`From the barcode`}>
      <div className="card-body gap-3 p-4">
        <h2 className="flex items-center gap-2 font-semibold text-base-content">
          <span className="icon-[tabler--barcode] size-5 text-primary" />
          <Trans>From the barcode</Trans>
        </h2>
        {rows.length > 0 && (
          <ul className="flex flex-col divide-y divide-base-content/10">
            {rows.map((r) => (
              <li key={r.label} className="flex items-start gap-3 py-2">
                <span className="w-16 shrink-0 pt-1.5 text-sm text-base-content/70">{r.label}</span>
                <ClampedText id={`product-${r.label}`} text={r.display} />
                <button type="button" className="btn btn-text btn-primary btn-sm" disabled={busy} onClick={() => apply.mutate(r.patch)}>
                  <Trans>Apply</Trans>
                </button>
              </li>
            ))}
          </ul>
        )}
        {p.images.length > 0 && (
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm text-base-content/70">{p.kind === "book" ? (p.images.length > 1 ? <Trans>Covers — tap one to add it</Trans> : <Trans>Its cover — tap to add it</Trans>) : <Trans>Product photos — tap one to add it</Trans>}</p>
              <button type="button" className="btn btn-text btn-sm" aria-pressed={big} onClick={() => setBig(!big)}>
                <span className={`${big ? "icon-[tabler--layout-list]" : "icon-[tabler--layout-grid]"} size-4`} aria-hidden />
                {big ? <Trans>Smaller</Trans> : <Trans>Bigger</Trans>}
              </button>
            </div>
            <div className={big ? "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" : "flex gap-2 overflow-x-auto pb-1"}>
              {(big ? p.images : p.images.slice(0, 6)).map((src, i) => (
                <button
                  key={src}
                  type="button"
                  className={`relative overflow-hidden rounded-field border border-base-content/10 bg-white ${
                    big ? (p.kind === "book" ? "aspect-[2/3] w-full" : "aspect-square w-full") : p.kind === "book" ? "h-36 w-24 shrink-0" : "size-24 shrink-0"
                  }`}
                  disabled={busy || isAdded(src)}
                  onClick={() => photo.mutate(i)}
                  aria-label={isAdded(src) ? t`Product photo ${ph({ number: i + 1 })}, added` : t`Use product photo ${ph({ number: i + 1 })}`}
                >
                  <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className={`size-full object-contain ${isAdded(src) ? "opacity-50" : ""}`} />
                  {isAdded(src) && (
                    <span className="absolute inset-0 m-auto flex size-10 items-center justify-center rounded-full bg-success text-success-content shadow" aria-hidden>
                      <span className="icon-[tabler--check] size-6" />
                    </span>
                  )}
                  {usingPhoto === i && <span className="loading loading-spinner loading-sm absolute inset-0 m-auto text-primary" />}
                </button>
              ))}
            </div>
          </div>
        )}
        {(apply.isError || (photo.isError && !alreadyThere(photo.error))) && (
          <p className="text-sm text-error">{apply.error?.message ?? photo.error?.message}</p>
        )}
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-base-content/70"><Trans>From {ph({ source: p.source })} — check before applying.</Trans></p>
          <button type="button" className="btn btn-text btn-sm" disabled={busy} onClick={() => dismiss.mutate()}>
            <Trans>Dismiss</Trans>
          </button>
        </div>
      </div>
    </section>
  );
}

/** A dismissed "From the barcode" card's way back: "Show what the barcode found" (below the reading card). */
export function ProductBringBack({ item, householdId }: { item: ItemListing; householdId: string }) {
  const qc = useQueryClient();
  const key = ["product", householdId, item.id, item.barcode];
  // The same query as the card's, so it's shared.
  const product = useQuery({ queryKey: key, queryFn: () => api.itemProduct(item.id), enabled: Boolean(item.barcode) });
  const bringBack = useMutation({ mutationFn: () => api.undismissProduct(item.id), onSuccess: () => qc.invalidateQueries({ queryKey: key }) });
  if (product.data?.status !== "dismissed") return null;
  return (
    <button type="button" className="btn btn-text btn-sm self-start text-base-content/70" disabled={bringBack.isPending} onClick={() => bringBack.mutate()}>
      <span className="icon-[tabler--barcode] size-4" aria-hidden />
      <Trans>Show what the barcode found</Trans>
    </button>
  );
}

/** Two lines of a long text (a book's blurb), with More / Less — offered only when it really runs past two lines. */
function ClampedText({ id, text }: { id: string; text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const check = () => setLong(el.scrollHeight > el.clientHeight + 1);
    check();
    const watch = new ResizeObserver(check);
    watch.observe(el);
    return () => watch.disconnect();
  }, [text, open]);
  return (
    <div className="min-w-0 flex-1 pt-1">
      <p ref={ref} id={id} className={`font-medium whitespace-pre-line text-base-content ${open ? "" : "line-clamp-2"}`}>
        {text}
      </p>
      {(long || open) && (
        <button type="button" className="link link-primary tap text-sm" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {open ? <Trans>Less</Trans> : <Trans>More</Trans>}
        </button>
      )}
    </div>
  );
}

/**
 * "From the VIN": what NHTSA's decoder says about a vehicle's VIN (server: lib/vehicles.ts) — a name like "2003 Honda
 * Accord EX-V6", its make and model to apply with a tap, and what else it said (body, engine, drive). Looked up in the
 * background; the item is fetched again until the answer is in.
 */
export function VehicleSuggestions({ item, householdId }: { item: ItemListing; householdId: string }) {
  const qc = useQueryClient();
  const itemKey = ["item", householdId, item.id];
  const refreshItem = () => Promise.all([qc.invalidateQueries({ queryKey: itemKey }), qc.invalidateQueries({ queryKey: ["items", householdId] })]);
  const apply = useMutation({ mutationFn: (patch: ItemPatch) => api.updateItem(item.id, patch), onSuccess: refreshItem });
  const v = item.vehicle;
  const pending = v?.status === "pending";
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void qc.invalidateQueries({ queryKey: itemKey }), 3000);
    const stop = setTimeout(() => clearInterval(timer), 2 * 60 * 1000);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, item.id]);

  if (!v) return null;
  if (pending) {
    return (
      <p className="flex items-center gap-2 text-sm text-base-content/70">
        <span className="loading loading-spinner loading-xs text-primary" />
        <Trans>Reading VIN {ph({ vin: v.vin })}…</Trans>
      </p>
    );
  }
  if (v.status === "unknown") {
    return <p className="text-sm text-base-content/70"><Trans>NHTSA couldn't read VIN {ph({ vin: v.vin })} — check it for a typo.</Trans></p>;
  }

  const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
  const title = [v.year, v.make, v.model, v.trim].filter(Boolean).join(" ");
  const rows: { label: string; display: string; patch: ItemPatch }[] = [
    title && !same(item.name, title) && { label: t`Name`, display: title, patch: { name: title } },
    v.make && !same(item.brand, v.make) && { label: t`Brand`, display: v.make, patch: { brand: v.make } },
    v.model && !same(item.model, v.model) && { label: t`Model`, display: v.model, patch: { model: v.model } },
  ].filter(Boolean) as { label: string; display: string; patch: ItemPatch }[];
  const facts = [v.body, v.engine, v.drive].filter(Boolean).join(" · ");

  return (
    <section className="card border border-primary/20" aria-label={t`From the VIN`}>
      <div className="card-body gap-3 p-4">
        <h2 className="flex items-center gap-2 font-semibold text-base-content">
          <span className="icon-[tabler--car] size-5 text-primary" />
          <Trans>From the VIN</Trans>
        </h2>
        <p className="text-sm text-base-content/80">
          <span className="font-medium text-base-content">{title}</span>
          {facts && <span className="block text-base-content/70">{facts}</span>}
        </p>
        {rows.length > 0 && (
          <ul className="flex flex-col divide-y divide-base-content/10">
            {rows.map((r) => (
              <li key={r.label} className="flex items-center gap-3 py-2">
                <span className="w-16 shrink-0 text-sm text-base-content/70">{r.label}</span>
                <span className="line-clamp-2 min-w-0 flex-1 font-medium text-base-content">{r.display}</span>
                <button type="button" className="btn btn-text btn-primary btn-sm" disabled={apply.isPending} onClick={() => apply.mutate(r.patch)}>
                  <Trans>Apply</Trans>
                </button>
              </li>
            ))}
          </ul>
        )}
        {apply.isError && <p className="text-sm text-error">{apply.error.message}</p>}
        <p className="text-xs text-base-content/70"><Trans>From NHTSA's VIN decoder ({ph({ vin: v.vin })}) — check before applying.</Trans></p>
      </div>
    </section>
  );
}
