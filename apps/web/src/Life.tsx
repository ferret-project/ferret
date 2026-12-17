/**
 * A thing's life on its page (server: lib/life.ts): what happened to it, dated by when it happened — bought, installed,
 * photos by the day they were taken, dated notes, moves, warranties, repairs, maintenance, claims, loans — by year, then
 * Today and what's ahead (warranty ends, maintenance due, when it's likely due for replacement). Shown once there's more
 * than one moment to tell (or a note): a thing with only a purchase date keeps that in its details. Writers add a dated
 * note here or from the ⋯ menu (NoteDialog); tapping a note changes it.
 */
import type { ItemLifeEvent, ItemNote } from "@ferret/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "./lib/api";
import { money } from "./lib/money";
import { DISPOSITIONS } from "./Gone";
import { CLAIM_STATUS } from "./Claims";
import { DialogActions, Modal } from "./Modal";
import { t, ph, plural } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { ClaimStatus } from "@ferret/shared";

/** Past moments shown before "Show its whole life". */
const RECENT = 5;

const ICON: Record<ItemLifeEvent["kind"], string> = {
  bought: "icon-[tabler--shopping-bag]",
  installed: "icon-[tabler--tool]",
  added: "icon-[tabler--circle-plus]",
  photos: "icon-[tabler--photo]",
  note: "icon-[tabler--note]",
  moved: "icon-[tabler--arrows-move]",
  warranty: "icon-[tabler--shield-check]",
  "warranty-ended": "icon-[tabler--shield-off]",
  "warranty-ends": "icon-[tabler--shield-half]",
  repair: "icon-[tabler--hammer]",
  maintenance: "icon-[tabler--circle-check]",
  "maintenance-due": "icon-[tabler--calendar-due]",
  claim: "icon-[tabler--file-alert]",
  "claim-closed": "icon-[tabler--file-check]",
  lent: "icon-[tabler--arrow-up-right]",
  "lent-back": "icon-[tabler--arrow-back-up]",
  borrowed: "icon-[tabler--arrow-down-left]",
  "borrowed-back": "icon-[tabler--arrow-back-up]",
  kept: "icon-[tabler--heart-handshake]",
  gone: "icon-[tabler--door-exit]",
  worn: "icon-[tabler--hourglass-empty]",
  "return-by": "icon-[tabler--receipt-refund]",
  replace: "icon-[tabler--refresh]",
};

/** What happened, in words. */
function whatText(e: ItemLifeEvent, today: string): string {
  const x = e.text ?? "";
  switch (e.kind) {
    case "bought":
      return t`Bought`;
    case "installed":
      return t`Installed`;
    case "added":
      return t`Added to Ferret`;
    case "photos":
      return plural(e.photoIds?.length ?? 0, { one: "# photo", other: "# photos" });
    case "note":
      return x;
    case "moved":
      return t`Moved: ${ph({ where: x })}`;
    case "warranty":
      return x ? t`Warranty from ${ph({ provider: x })}` : t`Warranty started`;
    case "warranty-ended":
      return t`Warranty ended`;
    case "warranty-ends":
      return x ? t`Warranty from ${ph({ provider: x })} ends` : t`Warranty ends`;
    case "repair":
      return t`Repaired: ${ph({ work: x })}`;
    case "maintenance":
      return t`Done: ${ph({ task: x })}`;
    case "maintenance-due":
      return e.on < today ? t`Overdue: ${ph({ task: x })}` : t`Due: ${ph({ task: x })}`;
    case "claim":
      return t`Warranty claim: ${ph({ problem: x })}`;
    case "claim-closed": {
      const status = CLAIM_STATUS[e.detail as ClaimStatus];
      return status ? t`Claim closed: ${ph({ status: t(status.label) })}` : t`Claim closed`;
    }
    case "lent":
      return t`Lent to ${ph({ person: x })}`;
    case "lent-back":
      return t`Back from ${ph({ person: x })}`;
    case "borrowed":
      return t`Borrowed from ${ph({ person: x })}`;
    case "borrowed-back":
      return t`Given back to ${ph({ person: x })}`;
    case "kept":
      return t`Kept it, from ${ph({ person: x })}`;
    case "gone": {
      const d = DISPOSITIONS.find((g) => g.value === e.detail);
      return d ? t(d.past) : t`No longer have it`;
    }
    case "worn":
      return t`Reached its typical life (about ${ph({ years: e.detail ?? "" })} years)`;
    case "return-by":
      return t`Last day to return it`;
    case "replace":
      return t`Likely due for replacement (lasts about ${ph({ years: e.detail ?? "" })} years)`;
  }
}

const dayText = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const fullDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

/** Moments that tell a story: more than "added" and a typical lifespan. */
export function lifeWorthShowing(events: ItemLifeEvent[]) {
  return events.some((e) => e.kind === "note") || events.filter((e) => e.kind !== "added" && e.kind !== "replace").length >= 2;
}

export function ItemLife({
  itemId,
  householdId,
  canEdit,
  onOpenPhoto,
  onShown,
}: {
  itemId: string;
  householdId: string;
  canEdit: boolean;
  onOpenPhoto: (attachmentId: string) => void;
  /** Whether it shows (the page folds its history away when it does). */
  onShown?: (shown: boolean) => void;
}) {
  const life = useQuery({ queryKey: ["item", householdId, itemId, "life"], queryFn: () => api.itemLife(itemId) });
  const [all, setAll] = useState(false);
  const [note, setNote] = useState<ItemNote | "new" | null>(null);
  const events = life.data?.events ?? [];
  const shown = Boolean(life.data) && lifeWorthShowing(events);
  // Tell the page once it's known.
  const known = Boolean(life.data);
  useEffect(() => {
    if (known) onShown?.(shown);
  }, [known, shown, onShown]);
  if (!life.data || !shown) return null;
  const today = life.data.today;
  const past = events.filter((e) => !e.upcoming);
  const ahead = events.filter((e) => e.upcoming);
  const pastShown = all ? past : past.slice(-RECENT);
  const hiddenCount = past.length - pastShown.length;

  // Past moments by year, oldest first.
  const years: { year: string; events: ItemLifeEvent[] }[] = [];
  for (const e of pastShown) {
    const y = e.on.slice(0, 4);
    if (years.at(-1)?.year !== y) years.push({ year: y, events: [] });
    years.at(-1)!.events.push(e);
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby={`life-${itemId}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 id={`life-${itemId}`} className="text-base-content flex items-center gap-2 font-semibold">
          <span className="icon-[tabler--timeline] text-primary size-5" />
          <Trans>Its life</Trans>
        </h2>
        {canEdit && (
          <button type="button" className="btn btn-text btn-sm" onClick={() => setNote("new")}>
            <span className="icon-[tabler--plus] size-4" />
            <Trans>Add a note</Trans>
          </button>
        )}
      </div>
      <div className="card">
        <div className="card-body gap-1 p-3 sm:p-4">
          {hiddenCount > 0 && (
            <button type="button" className="btn btn-text btn-sm self-start" onClick={() => setAll(true)}>
              <span className="icon-[tabler--chevrons-up] size-4" />
              {plural(hiddenCount, { one: "Show # earlier moment", other: "Show # earlier moments" })}
            </button>
          )}
          {years.map((y) => (
            <div key={y.year}>
              <h3 className="text-base-content/70 py-1 text-sm font-semibold tabular-nums">{y.year}</h3>
              <ol>
                {y.events.map((e, i) => (
                  <Moment key={`${e.kind}-${e.on}-${i}`} e={e} today={today} canEdit={canEdit} onOpenPhoto={onOpenPhoto} onEditNote={setNote} />
                ))}
              </ol>
            </div>
          ))}
          {ahead.length > 0 && (
            <>
              {/* Today: what's above happened, what's below is ahead. */}
              <div className="text-primary flex items-center gap-2 py-2 text-xs font-semibold" role="separator">
                <span className="bg-primary/40 h-px flex-1" />
                <Trans>Today</Trans>
                <span className="bg-primary/40 h-px flex-1" />
              </div>
              <ol>
                {ahead.map((e, i) => (
                  <Moment key={`${e.kind}-${e.on}-${i}`} e={e} today={today} canEdit={canEdit} onOpenPhoto={onOpenPhoto} onEditNote={setNote} />
                ))}
              </ol>
            </>
          )}
        </div>
      </div>
      {note && <NoteDialog itemId={itemId} householdId={householdId} note={note === "new" ? null : note} today={today} onClose={() => setNote(null)} />}
    </section>
  );
}

function Moment({
  e,
  today,
  canEdit,
  onOpenPhoto,
  onEditNote,
}: {
  e: ItemLifeEvent;
  today: string;
  canEdit: boolean;
  onOpenPhoto: (id: string) => void;
  onEditNote: (n: ItemNote) => void;
}) {
  const overdue = e.upcoming && e.on < today;
  const when = e.kind === "replace" ? t`Around ${ph({ year: e.on.slice(0, 4) })}` : e.upcoming ? fullDate(e.on) : dayText(e.on);
  const what = whatText(e, today);
  return (
    <li className="flex gap-3">
      <div className="flex flex-col items-center">
        <span
          className={`flex size-8 shrink-0 items-center justify-center rounded-full ${
            overdue ? "bg-warning/15 text-warning" : e.upcoming ? "border border-dashed border-base-content/30 text-base-content/70" : "bg-primary/10 text-primary"
          }`}
        >
          <span className={`${ICON[e.kind]} size-4`} />
        </span>
        <span className="w-px grow bg-base-content/15" />
      </div>
      <div className="min-w-0 flex-1 pb-4">
        <p className="text-xs text-base-content/70 tabular-nums" title={fullDate(e.on)}>
          {when}
        </p>
        {e.kind === "note" && canEdit && e.noteId ? (
          <button
            type="button"
            className="tap link link-hover text-start text-sm whitespace-pre-line break-words text-base-content"
            aria-label={t`Change the note: ${ph({ note: what })}`}
            onClick={() => onEditNote({ id: e.noteId!, itemId: "", on: e.on, text: e.text ?? "" })}
          >
            {what}
          </button>
        ) : (
          <p className={`text-sm break-words ${e.kind === "note" ? "whitespace-pre-line" : ""} ${overdue ? "text-warning" : "text-base-content"}`}>{what}</p>
        )}
        {e.costCents != null && e.costCents > 0 && <p className="text-xs text-base-content/70">{money(e.costCents)}</p>}
        {e.photoIds && e.photoIds.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2">
            {e.photoIds.map((id) => (
              <li key={id}>
                <button type="button" className="block size-16 overflow-hidden rounded-field focus-visible:outline-2 focus-visible:outline-primary" aria-label={t`Show the photo full screen`} onClick={() => onOpenPhoto(id)}>
                  <img src={api.thumbnailUrl(id)} alt="" loading="lazy" className="size-full object-cover" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

/** Add a dated note, or change or remove one. */
export function NoteDialog({ itemId, householdId, note, today, onClose }: { itemId: string; householdId: string; note: ItemNote | null; today: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [on, setOn] = useState(note?.on ?? today);
  const [text, setText] = useState(note?.text ?? "");
  const done = () => {
    void qc.invalidateQueries({ queryKey: ["item", householdId, itemId] });
    onClose();
  };
  const save = useMutation({
    mutationFn: () => (note ? api.updateItemNote(note.id, { on, text: text.trim() }) : api.addItemNote(itemId, { on, text: text.trim() })),
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.deleteItemNote(note!.id), onSuccess: done });
  const error = save.error ?? remove.error;
  return (
    <Modal id="item-note" title={note ? t`Change the note` : t`Add a note`} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (text.trim()) save.mutate();
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium"><Trans>Note</Trans></span>
          <textarea
            className="textarea min-h-28"
            value={text}
            onChange={(ev) => setText(ev.target.value)}
            placeholder={t`e.g. Anode rod looked worn — replace it at the next flush`}
            maxLength={5000}
            required
            autoFocus
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium"><Trans>On</Trans></span>
          <input className="input" type="date" value={on} max={today} onChange={(ev) => setOn(ev.target.value)} required />
        </label>
        <p className="text-sm text-base-content/70">
          <Trans>It goes on its life at that day. For something always true of it (settings, where the spare key is), use Notes in Edit.</Trans>
        </p>
        {error && <p className="text-sm text-error">{error.message}</p>}
        <DialogActions>
          {note && (
            <button
              type="button"
              className="btn btn-text btn-error me-auto"
              disabled={remove.isPending}
              onClick={() => window.confirm(t`Remove this note?`) && remove.mutate()}
            >
              <Trans>Remove</Trans>
            </button>
          )}
          <button type="button" className="btn btn-text" onClick={onClose}>
            <Trans>Cancel</Trans>
          </button>
          <button type="submit" className="btn btn-primary" disabled={save.isPending || !text.trim() || !on}>
            <Trans>Save</Trans>
          </button>
        </DialogActions>
      </form>
    </Modal>
  );
}
