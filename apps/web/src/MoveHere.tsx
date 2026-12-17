/**
 * "Move things here": a scanning session on a place's page or a box's. Each thing scanned (its QR label, a sticker of
 * its own, or its barcode) moves here at once — beep, a line saying where it came from, Undo — and the camera keeps
 * going. A code on several things asks which. Moving a box brings what's in it (the server keeps them in step).
 * AlreadyInFerret is the same without a code: what's typed into a place's or a box's Add line also finds things
 * already in Ferret, each with Move here.
 */
import type { ItemListing, ScanCandidate } from "@ferret/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "./lib/api";
import { Scanner } from "./Scanner";
import { useDebounced } from "./Combobox";
import { useFeedback } from "./ScanSession";
import { t, ph, plural } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";

export type MoveTarget = { locationId: string; name: string } | { boxId: string; name: string };

type Moved = { id: string; name: string; from: string | null; was: { locationId: string | null; containerItemId: string | null }; undone?: boolean };
type Panel = { kind: "moved"; moved: Moved } | { kind: "note"; text: string } | { kind: "choose"; items: ScanCandidate[] };

/** Is it kept right here already (a box: directly inside; a place: there, not in a box)? */
function isHere(it: ItemListing, target: MoveTarget) {
  return "boxId" in target ? it.container?.id === target.boxId : !it.container && it.locationId === target.locationId;
}

/** Where it was, in words, for "from …". */
function whereOf(it: ItemListing) {
  return it.container ? it.container.name : (it.place ?? null);
}

export function MoveHere({ target, onClose }: { target: MoveTarget; onClose: () => void }) {
  const qc = useQueryClient();
  const { prepare, beep } = useFeedback();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [count, setCount] = useState(0);
  const boxId = "boxId" in target ? target.boxId : null;

  const changed = () => {
    for (const key of ["items", "item", "places", "overview", "misplaced", "room-review", "room-reviews"]) void qc.invalidateQueries({ queryKey: [key] });
  };

  async function move(id: string) {
    const it = await api.getItem(id);
    if (boxId && it.id === boxId) {
      beep(false);
      return setPanel({ kind: "note", text: t`That's ${ph({ name: target.name })} itself.` });
    }
    if (isHere(it, target)) {
      beep(true);
      return setPanel({ kind: "note", text: t`${ph({ name: it.name })} is already here.` });
    }
    await api.updateItem(it.id, boxId ? { containerItemId: boxId } : { containerItemId: null, locationId: (target as { locationId: string }).locationId });
    // In your hand, so not missing any more.
    if (it.missingSince) await api.markSeen(it.id).catch(() => {});
    beep(true);
    setCount((n) => n + 1);
    setPanel({
      kind: "moved",
      moved: { id: it.id, name: it.name, from: whereOf(it), was: { locationId: it.locationId ?? null, containerItemId: it.container?.id ?? null } },
    });
    changed();
  }

  async function undo(m: Moved) {
    try {
      await api.updateItem(m.id, m.was.containerItemId ? { containerItemId: m.was.containerItemId } : { containerItemId: null, locationId: m.was.locationId });
      setCount((n) => n - 1);
      setPanel({ kind: "moved", moved: { ...m, undone: true } });
      changed();
    } catch (err) {
      setPanel({ kind: "note", text: (err as Error).message });
    }
  }

  async function onResult(code: string) {
    prepare();
    try {
      const found = await api.scan({ code, mode: "lookup" });
      if (found.action === "open" && found.item) await move(found.item.id);
      else if (found.action === "choose") setPanel({ kind: "choose", items: found.items });
      else {
        beep(false);
        setPanel({
          kind: "note",
          text: found.action === "open" ? t`That's a place's label (or a blank one) — scan the things to move.` : t`Nothing here has that code.`,
        });
      }
    } catch (err) {
      beep(false);
      setPanel({ kind: "note", text: (err as Error).message });
    }
    return true;
  }

  const card = "rounded-box bg-base-100 p-3 shadow-lg";
  return (
    <Scanner
      onResult={onResult}
      onClose={onClose}
      paused={panel?.kind === "choose"}
      top={
        <div className="px-3 pb-2 text-center text-white">
          <p className="font-medium"><Trans>Moving things to {ph({ name: target.name })}</Trans></p>
          <p className="text-xs text-white/70">
            {count > 0 ? plural(count, { one: "# moved so far", other: "# moved so far" }) : t`Scan each thing's label or barcode.`}
          </p>
        </div>
      }
      panel={
        panel &&
        (panel.kind === "choose" ? (
          <div className={card} role="dialog" aria-label={t`Which one?`}>
            <p className="mb-2 font-medium"><Trans>Which one are you moving?</Trans></p>
            <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
              {panel.items.map((i) => (
                <li key={i.id}>
                  <button
                    type="button"
                    className="btn btn-soft btn-primary btn-wrap w-full justify-start text-start"
                    onClick={() => {
                      setPanel(null);
                      move(i.id).catch((err: Error) => setPanel({ kind: "note", text: err.message }));
                    }}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{i.name}</span>
                      {i.place && <span className="block truncate text-xs font-normal text-base-content/70">{i.place}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="btn btn-text btn-sm mt-2" onClick={() => setPanel(null)}>
              <Trans>Never mind</Trans>
            </button>
          </div>
        ) : panel.kind === "note" ? (
          <div className={`${card} flex items-center gap-3`} role="status" aria-live="polite">
            <span className="icon-[tabler--info-circle] size-7 shrink-0 text-info" />
            <p className="min-w-0 flex-1 text-sm">{panel.text}</p>
          </div>
        ) : (
          <div className={`${card} flex items-center gap-3`} role="status" aria-live="polite">
            <span className={`${panel.moved.undone ? "icon-[tabler--arrow-back-up] text-base-content/70" : "icon-[tabler--circle-check] text-success"} size-7 shrink-0`} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{panel.moved.name}</p>
              <p className="truncate text-sm text-base-content/70">
                {panel.moved.undone
                  ? t`Put back`
                  : panel.moved.from
                    ? t`Moved here from ${ph({ from: panel.moved.from })}`
                    : t`Moved here`}
              </p>
            </div>
            {!panel.moved.undone && (
              <button type="button" className="btn btn-soft btn-sm" onClick={() => void undo(panel.moved)}>
                <Trans>Undo</Trans>
              </button>
            )}
          </div>
        ))
      }
    />
  );
}

/** The button that starts it, for people who can edit. */
export function MoveHereButton({ target, className = "btn btn-soft btn-primary btn-sm" }: { target: MoveTarget; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <span className="icon-[tabler--scan] size-4" />
        <Trans>Move things here</Trans>
      </button>
      {open && <MoveHere target={target} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * Under a place's or a box's Add line: things already in Ferret whose name matches what's typed, kept somewhere else,
 * each with Move here — so a thing without a label moves in without opening it, and a second one isn't added by
 * mistake. Enter in the Add line still adds a new thing. After a move: a line saying so, with Undo.
 */
export function AlreadyInFerret({ householdId, text, target, onMoved }: { householdId: string; text: string; target: MoveTarget; onMoved?: () => void }) {
  const qc = useQueryClient();
  const q = useDebounced(text.trim(), 250);
  const [moved, setMoved] = useState<Moved | null>(null);
  const matches = useQuery({
    queryKey: ["items", householdId, "already", q],
    queryFn: () => api.listItems(q, { limit: 8 }),
    enabled: q.length >= 2,
    placeholderData: (previous) => previous,
  });
  const changed = () => {
    for (const key of ["items", "item", "places", "overview", "misplaced", "room-review", "room-reviews"]) void qc.invalidateQueries({ queryKey: [key] });
  };
  const boxId = "boxId" in target ? target.boxId : null;
  const move = useMutation({
    mutationFn: async (it: ItemListing) => {
      await api.updateItem(it.id, boxId ? { containerItemId: boxId } : { containerItemId: null, locationId: (target as { locationId: string }).locationId });
      // Found it to move it, so it isn't missing any more.
      if (it.missingSince) await api.markSeen(it.id).catch(() => {});
      return { id: it.id, name: it.name, from: whereOf(it), was: { locationId: it.locationId ?? null, containerItemId: it.container?.id ?? null } };
    },
    onSuccess: (m) => {
      setMoved(m);
      changed();
      onMoved?.();
    },
  });
  const undo = useMutation({
    mutationFn: (m: Moved) =>
      api.updateItem(m.id, m.was.containerItemId ? { containerItemId: m.was.containerItemId } : { containerItemId: null, locationId: m.was.locationId }),
    onSuccess: (_, m) => {
      setMoved({ ...m, undone: true });
      changed();
    },
  });

  const list = q.length >= 2 ? (matches.data?.data ?? []).filter((it) => it.id !== boxId && !isHere(it, target)).slice(0, 4) : [];
  const error = move.error ?? undo.error;
  if (!list.length && !moved && !error) return null;
  return (
    <div className="flex w-full flex-col gap-2">
      {moved && (
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-base-content/80" role="status">
          <span className="icon-[tabler--check] size-4 text-success" />
          <span className="min-w-0 flex-1">
            {moved.undone
              ? t`${ph({ name: moved.name })} is back where it was.`
              : moved.from
                ? t`Moved ${ph({ name: moved.name })} here from ${ph({ from: moved.from })}.`
                : t`Moved ${ph({ name: moved.name })} here.`}
          </span>
          {!moved.undone && (
            <button type="button" className="link link-primary tap" disabled={undo.isPending} onClick={() => undo.mutate(moved)}>
              <Trans>Undo</Trans>
            </button>
          )}
        </p>
      )}
      {error && <div className="alert alert-soft alert-error text-sm">{error.message}</div>}
      {list.length > 0 && (
        <section aria-label={t`Already in Ferret`} className="flex flex-col gap-1">
          <h3 className="text-xs font-medium text-base-content/70"><Trans>Already in Ferret</Trans></h3>
          <ul className="flex flex-col divide-y divide-base-content/10">
            {list.map((it) => (
              <li key={it.id} className="flex items-center gap-3 py-1.5">
                {it.photoId ? (
                  <img src={api.thumbnailUrl(it.photoId)} alt="" loading="lazy" className="size-10 shrink-0 rounded-field object-cover" />
                ) : (
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-field bg-base-200 text-base-content/40">
                    <span className={`${it.isContainer ? "icon-[tabler--package]" : "icon-[tabler--box]"} size-5`} />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base-content">{it.name}</span>
                  <span className="block truncate text-xs text-base-content/70">
                    {it.container ? t`In ${ph({ box: it.container.name })}` : (it.place ?? t`No place yet`)}
                  </span>
                </span>
                <button type="button" className="btn btn-soft btn-primary shrink-0" disabled={move.isPending} onClick={() => move.mutate(it)}>
                  <Trans>Move here</Trans>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
