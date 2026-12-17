/**
 * A thing's ⋯ menu in its top bar: what's done with it now and then, out of its details — print or export, look for
 * its manual; still here / can't find it / away for now (writers, while it's here); add another like
 * it, merge with another. The page keeps what it *is*: where it's kept, when it was last seen, a missing or away banner.
 */
import type { ItemListing } from "@ferret/shared";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "./lib/api";
import { itemSheetHref } from "./lib/route";
import { manualSearchUrl } from "./Links";
import { AwayDialog, useRefreshTracking } from "./Tracking";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";

export function ItemMenu({
  item,
  householdId,
  canEdit,
  onAddAnother,
  onMerge,
  onAddNote,
}: {
  item: ItemListing;
  householdId: string;
  canEdit: boolean;
  /** "Add another like this" (writers; not on a wanted thing). */
  onAddAnother?: () => void;
  onMerge?: () => void;
  /** A dated note on its life (writers). */
  onAddNote?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [away, setAway] = useState(false);
  const refresh = useRefreshTracking(householdId);
  const close = () => setOpen(false);
  const seen = useMutation({ mutationFn: () => api.markSeen(item.id), onSuccess: () => (close(), refresh()) });
  const missing = useMutation({ mutationFn: () => api.markMissing(item.id), onSuccess: () => (close(), refresh()) });
  useEffect(() => {
    if (!open) return;
    const onEvent = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element).closest("#item-menu")) setOpen(false);
    };
    document.addEventListener("click", onEvent);
    document.addEventListener("keydown", onEvent);
    return () => {
      document.removeEventListener("click", onEvent);
      document.removeEventListener("keydown", onEvent);
    };
  }, [open]);

  const tracking = canEdit && !item.disposition && !item.missingSince;
  const manual = manualSearchUrl(item);
  const error = seen.error ?? missing.error;

  return (
    <div id="item-menu" className={`dropdown relative inline-flex ${open ? "open" : ""}`}>
      <button
        type="button"
        className="btn btn-soft btn-primary btn-sm btn-square shrink-0"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t`More`}
        title={t`More`}
        onClick={() => (seen.reset(), missing.reset(), setOpen(!open))}
      >
        <span className="icon-[tabler--dots] size-5 shrink-0" />
      </button>
      {open && (
        <ul className="dropdown-menu dropdown-open:opacity-100 absolute end-0 top-full z-30 mt-1 max-h-[80dvh] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto [&_.dropdown-item]:whitespace-normal" role="menu" aria-label={t`More`}>
          {tracking && (
            <>
              <li>
                <button type="button" className="dropdown-item" role="menuitem" disabled={seen.isPending} onClick={() => seen.mutate()}>
                  <span className="icon-[tabler--eye-check] size-5 shrink-0" />
                  {item.isContainer && item.contents ? t`Still here, with what's inside` : t`Still here`}
                </button>
              </li>
              <li>
                <button type="button" className="dropdown-item" role="menuitem" disabled={missing.isPending} onClick={() => missing.mutate()}>
                  <span className="icon-[tabler--map-pin-question] size-5 shrink-0" />
                  <Trans>Can't find it</Trans>
                </button>
              </li>
              {!item.away && !item.loan && (
                <li>
                  <button type="button" className="dropdown-item" role="menuitem" onClick={() => (close(), setAway(true))}>
                    <span className="icon-[tabler--plane-departure] size-5 shrink-0" />
                    <Trans>Away for now…</Trans>
                  </button>
                </li>
              )}
              <li className="my-1 border-t border-base-content/10" role="separator" />
            </>
          )}
          {onAddNote && (
            <li>
              <button type="button" className="dropdown-item" role="menuitem" onClick={() => (close(), onAddNote())}>
                <span className="icon-[tabler--note] size-5 shrink-0" />
                <Trans>Add a note</Trans>
              </button>
            </li>
          )}
          {onAddAnother && (
            <li>
              <button type="button" className="dropdown-item" role="menuitem" onClick={() => (close(), onAddAnother())}>
                <span className="icon-[tabler--copy-plus] size-5 shrink-0" />
                <Trans>Add another like this</Trans>
              </button>
            </li>
          )}
          {onMerge && (
            <li>
              <button type="button" className="dropdown-item" role="menuitem" onClick={() => (close(), onMerge())}>
                <span className="icon-[tabler--arrow-merge] size-5 shrink-0" />
                <Trans>Merge with…</Trans>
              </button>
            </li>
          )}
          {(onAddNote || onAddAnother || onMerge) && <li className="my-1 border-t border-base-content/10" role="separator" />}
          <li>
            <a className="dropdown-item" role="menuitem" href={itemSheetHref(item.id)} onClick={close}>
              <span className="icon-[tabler--file-export] size-5 shrink-0" />
              <Trans>Print or export</Trans>
            </a>
          </li>
          {manual && (
            <li>
              {/* A search link only: the browser opens it, nothing leaves Ferret. */}
              <a className="dropdown-item" role="menuitem" href={manual} target="_blank" rel="noreferrer" onClick={close}>
                <span className="icon-[tabler--book] size-5 shrink-0" />
                <Trans>Look for its manual on archive.org</Trans>
              </a>
            </li>
          )}
          {error && <li className="px-3 py-1 text-sm text-error">{error.message}</li>}
        </ul>
      )}
      {away && <AwayDialog item={item} householdId={householdId} onClose={() => setAway(false)} />}
    </div>
  );
}
