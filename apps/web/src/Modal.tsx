/**
 * A FlyonUI modal driven by React (no FlyonUI JS): the `open` class plus
 * `overlay-open:` variants from flyonui/variants.css. Esc and the backdrop close it.
 * With `title`, it has a header bar like FlyonUI Pro "Dashboard Modal 10" and a
 * scrolling body, for long forms on a phone. On a phone it's a sheet from the bottom edge. Rendered at the end of <body>
 * (a portal), so a dialog opened from inside another dialog's form isn't a
 * form inside a form.
 */
import { type ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { t } from "@lingui/core/macro";

export function Modal({
  id,
  title,
  onClose,
  children,
}: {
  id: string;
  /** Header bar title; without one, the content brings its own heading (with id `${id}-title`). */
  title?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Escape closes only the top dialog (one can open another, e.g. "add a provider" from a task).
    const onKey = (e: KeyboardEvent) => {
      const open = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (e.key === "Escape" && open[open.length - 1] === dialog.current) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const close = (
    <button type="button" className="btn btn-circle btn-sm btn-text absolute end-3 top-3" aria-label={t`Close`} onClick={onClose}>
      <span className="icon-[tabler--x] size-4 text-base-content" />
    </button>
  );
  return createPortal(
    <>
      <div className="overlay-backdrop fixed inset-0 z-[79] bg-base-300/60" onClick={onClose} aria-hidden />
      {/* React events bubble through portals to whoever opened the dialog: keep a submit here from submitting their form too. */}
      <div
        ref={dialog}
        onSubmit={(e) => e.stopPropagation()}
        id={id}
        className="overlay modal modal-bottom grid-cols-1 open overlay-open:opacity-100 max-sm:px-0 max-sm:pb-0 sm:modal-middle motion-reduce:transition-none"
        role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}>
        <div className={`modal-dialog w-full ${title ? "max-w-175" : "max-w-147"}`}>
          <div className="modal-content max-h-[calc(100dvh-2rem)] max-sm:rounded-b-none">
            {title ? (
              <>
                <div className="modal-header">
                  <h3 id={`${id}-title`} className="text-xl font-semibold text-base-content">
                    {title}
                  </h3>
                  {close}
                </div>
                <div className="modal-body overflow-y-auto pb-(--pad-b) [--pad:1.5rem] [--pad-b:max(var(--pad),env(safe-area-inset-bottom))]">{children}</div>
              </>
            ) : (
              <div className="modal-body relative overflow-y-auto pb-(--pad-b) [--pad:1.5rem] [--pad-b:max(var(--pad),env(safe-area-inset-bottom))] sm:px-10 sm:pt-10 sm:[--pad:2.5rem]">
                {children}
                {close}
              </div>
            )}
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}

/**
 * A long dialog's Cancel/Save row: it stays in view at the top while the form scrolls, so a phone's
 * keyboard never covers it. In the source it is the form's last child (after the fields it saves);
 * -order-1 shows it first in the dialog's flex column, where the sticky top anchor can hold it.
 * Keep destructive actions out of it — put them below, on their own.
 */
export function DialogActions({ children }: { children: ReactNode }) {
  return (
    // --pad is the dialog body's side padding (set by Modal): the row's negative side margins bleed
    // over it so the row reaches the dialog's edges. The top needs no matching negative margin or
    // offset: a titled dialog's body has NO top padding (FlyonUI zeroes it under a header —
    // :where(.modal-header)+.modal-body{padding-top:0}), so top-0 sticks the row flush under the
    // header. A negative top offset instead slides the row up under the header and clips the tops
    // of the buttons, as live phone testing showed.
    <div className="sticky top-0 z-10 -order-1 mx-[calc(-1*var(--pad))] flex flex-wrap items-center justify-end gap-3 border-b border-base-300 bg-base-100 px-(--pad) pt-3 pb-3">
      {children}
    </div>
  );
}
