/**
 * Reading (server: lib/reading.ts): each person's own reading of the household's books. A book is a thing with an
 * ISBN barcode or a book/comic collectible, so the card shows on its page; #/reading is the person's shelves —
 * Continue, To read, Read this year, Series (collections with an order), Recently added. Status, progress, reads and
 * the rating are the person's own (viewers keep theirs too); the household sees only who is reading what.
 */
import type { ItemReading, ReadingBook, ReadingFormat, ReadingInput, ReadingStatus } from "@ferret/shared";
import { isBookThing } from "@ferret/shared/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { HelpLink } from "./HelpLink";
import { BookCopies } from "./ReadingServers";
import { api } from "./lib/api";
import { collectionHref, itemHref } from "./lib/route";
import { TopBar } from "./Nav";
import { t, ph, plural, msg } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { MessageDescriptor } from "@lingui/core";

const FORMAT: Record<ReadingFormat, MessageDescriptor> = { print: msg`Printed copy`, ebook: msg`E-book`, audio: msg`Audiobook` };
const STATUS: Record<ReadingStatus, MessageDescriptor> = { none: msg`Not started`, reading: msg`Reading`, finished: msg`Finished`, abandoned: msg`Didn't finish` };

const formatDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/** "Anna is reading it", "Sam finished it on Mar 3, 2026". */
function householdLine(p: ItemReading["household"][number]) {
  const name = p.name;
  if (p.status === "reading") return t`${ph({ name })} is reading it`;
  if (p.status === "finished") return p.finishedOn ? t`${ph({ name })} finished it on ${ph({ date: formatDate(p.finishedOn) })}` : t`${ph({ name })} has read it`;
  if (p.status === "abandoned") return t`${ph({ name })} didn't finish it`;
  return null;
}

// ── On a book thing's page ──────────────────────────────────────────────────

export function ReadingCard({ item, householdId, canEdit }: { item: { id: string; name: string; barcode?: string | null; collectible?: { kind?: string } | null }; householdId: string; canEdit: boolean }) {
  const book = isBookThing(item);
  const qc = useQueryClient();
  const reading = useQuery({ queryKey: ["reading", householdId, item.id], queryFn: () => api.reading(item.id), enabled: book });
  const [format, setFormat] = useState<ReadingFormat | null>(null);
  const [percent, setPercent] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const refresh = (r: ItemReading) => {
    qc.setQueryData(["reading", householdId, item.id], r);
    void qc.invalidateQueries({ queryKey: ["reading-shelves", householdId] });
  };
  const set = useMutation({ mutationFn: (input: ReadingInput) => api.setReading(item.id, input), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (readId: string) => api.deleteRead(item.id, readId), onSuccess: (r) => (setRemoving(null), refresh(r)) });
  const r = reading.data;
  if (!book || !r?.isBook) return null;

  const shownFormat = format ?? r.progress[0]?.format ?? "print";
  const progress = r.progress.find((p) => p.format === shownFormat);
  const error = set.error ?? remove.error;
  return (
    <section className="card" aria-labelledby="reading-title">
      <div className="card-body gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="reading-title" className="card-title flex items-center gap-2">
              <span className="icon-[tabler--book] size-5 text-primary" />
              <Trans>Your reading</Trans>
              <HelpLink page="guide/reading.html" label={t`Reading`} />
            </h2>
            <p className="text-sm text-base-content/70">
              {[t(STATUS[r.status]), r.timesRead > 1 ? plural(r.timesRead, { one: "read # time", other: "read # times" }) : null].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Stars rating={r.rating} onRate={(rating) => set.mutate({ rating })} busy={set.isPending} />
        </div>

        <div className="flex flex-wrap gap-2">
          {r.status !== "reading" && (
            <button type="button" className="btn btn-primary btn-sm" disabled={set.isPending} onClick={() => set.mutate({ status: "reading", format: shownFormat })}>
              <span className="icon-[tabler--book-2] size-4" />
              {r.timesRead > 0 ? <Trans>Read it again</Trans> : <Trans>Start reading</Trans>}
            </button>
          )}
          {r.status === "reading" && (
            <>
              <button type="button" className="btn btn-primary btn-sm" disabled={set.isPending} onClick={() => set.mutate({ status: "finished" })}>
                <span className="icon-[tabler--check] size-4" />
                <Trans>Finished it</Trans>
              </button>
              <button type="button" className="btn btn-soft btn-sm" disabled={set.isPending} onClick={() => set.mutate({ status: "abandoned" })}>
                <Trans>Didn't finish</Trans>
              </button>
            </>
          )}
          {r.status !== "reading" && (
            <button type="button" className={`btn btn-sm ${r.toRead ? "btn-secondary" : "btn-soft"}`} aria-pressed={r.toRead} disabled={set.isPending} onClick={() => set.mutate({ toRead: !r.toRead })}>
              <span className={`${r.toRead ? "icon-[tabler--bookmark-filled]" : "icon-[tabler--bookmark]"} size-4`} />
              {r.toRead ? <Trans>On your to-read list</Trans> : <Trans>Want to read</Trans>}
            </button>
          )}
        </div>

        {r.status === "reading" && (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number.parseFloat(percent);
              if (Number.isNaN(n)) return;
              set.mutate({ format: shownFormat, percent: Math.min(100, Math.max(0, n)) }, { onSuccess: () => setPercent("") });
            }}
          >
            <div>
              <label className="label-text" htmlFor="reading-format">
                <Trans>Copy</Trans>
              </label>
              <select id="reading-format" className="select" value={shownFormat} onChange={(e) => setFormat(e.target.value as ReadingFormat)}>
                {(Object.keys(FORMAT) as ReadingFormat[]).map((f) => (
                  <option key={f} value={f}>
                    {t(FORMAT[f])}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-text" htmlFor="reading-percent">
                <Trans>How far (%)</Trans>
              </label>
              <input
                id="reading-percent"
                className="input w-28"
                type="number"
                min={0}
                max={100}
                step="any"
                inputMode="decimal"
                placeholder={progress?.percent != null ? String(Math.round(progress.percent)) : "0"}
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
              />
            </div>
            <button className="btn btn-soft" disabled={set.isPending || percent.trim() === ""}>
              <Trans>Save</Trans>
            </button>
          </form>
        )}
        {r.progress.length > 0 && r.status === "reading" && (
          <ul className="flex flex-col gap-2">
            {r.progress.map((p) => (
              <li key={p.format} className="flex items-center gap-3 text-sm">
                <span className="w-28 shrink-0 text-base-content/70">{t(FORMAT[p.format])}</span>
                <span
                  className="progress flex flex-1"
                  role="progressbar"
                  aria-label={t`${ph({ format: t(FORMAT[p.format]) })} progress`}
                  aria-valuenow={Math.round(p.percent ?? 0)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <span className="progress-bar progress-primary" style={{ width: `${p.percent ?? 0}%` }} />
                </span>
                <span className="w-12 shrink-0 text-end tabular-nums">{p.percent != null ? `${Math.round(p.percent)}%` : "—"}</span>
              </li>
            ))}
          </ul>
        )}

        {r.reads.length > 0 && (
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-semibold text-base-content/70">
              <Trans>Your reads</Trans>
            </h3>
            <ul className="divide-y divide-base-300">
              {r.reads.map((read) => (
                <li key={read.id} className="flex min-h-11 flex-wrap items-center gap-2 py-1 text-sm">
                  <span className="min-w-0 flex-1">
                    {read.finishedOn
                      ? read.outcome === "abandoned"
                        ? t`Stopped ${ph({ date: formatDate(read.finishedOn) })}`
                        : t`Finished ${ph({ date: formatDate(read.finishedOn) })}`
                      : read.startedOn
                        ? t`Reading since ${ph({ date: formatDate(read.startedOn) })}`
                        : t`Reading now`}
                    <span className="text-base-content/70"> · {t(FORMAT[read.format])}</span>
                  </span>
                  {removing === read.id ? (
                    <span className="flex gap-1">
                      <button type="button" className="btn btn-text btn-sm" onClick={() => setRemoving(null)}>
                        <Trans>Keep</Trans>
                      </button>
                      <button type="button" className="btn btn-error btn-soft btn-sm" disabled={remove.isPending} onClick={() => remove.mutate(read.id)}>
                        <Trans>Remove this read</Trans>
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="btn btn-text btn-sm btn-square" aria-label={t`Remove this read`} onClick={() => setRemoving(read.id)}>
                      <span className="icon-[tabler--x] size-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <BookCopies itemId={item.id} householdId={householdId} canEdit={canEdit} />

        {r.household.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm text-base-content/70">
            {r.household.map((p) => {
              const line = householdLine(p);
              return line ? (
                <li key={p.name} className="flex items-center gap-2">
                  <span className="icon-[tabler--user] size-4" aria-hidden />
                  {line}
                </li>
              ) : null;
            })}
          </ul>
        )}
        {error && <div className="alert alert-soft alert-error text-sm">{error.message}</div>}
      </div>
    </section>
  );
}

/** 1–5 stars, private to the person; tapping the same star again clears it. */
function Stars({ rating, onRate, busy }: { rating: number | null; onRate: (r: number | null) => void; busy: boolean }) {
  return (
    <div className="flex" role="group" aria-label={t`Your rating`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className="btn btn-text btn-square btn-sm"
          disabled={busy}
          aria-pressed={rating != null && n <= rating}
          aria-label={plural(n, { one: "# star", other: "# stars" })}
          onClick={() => onRate(rating === n ? null : n)}
        >
          <span className={`${rating != null && n <= rating ? "icon-[tabler--star-filled] text-warning" : "icon-[tabler--star] text-base-content/50"} size-5`} />
        </button>
      ))}
    </div>
  );
}

// ── #/reading ───────────────────────────────────────────────────────────────

export function ReadingScreen({ householdId }: { householdId: string }) {
  const shelves = useQuery({ queryKey: ["reading-shelves", householdId], queryFn: api.readingShelves });
  const s = shelves.data;
  const empty = s && !s.continue.length && !s.toRead.length && !s.readThisYear.count && !s.recent.length && !s.series.length;
  return (
    <div className="min-h-dvh bg-base-200">
      <TopBar title={t`Reading`} back="#/" help={<HelpLink page="guide/reading.html" label={t`Reading`} />} />
      <main className="mx-auto flex max-w-4xl flex-col gap-6 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {shelves.isPending && <span className="loading loading-spinner mx-auto my-12 text-primary" />}
        {shelves.isError && <div className="alert alert-soft alert-error">{shelves.error.message}</div>}
        {empty && (
          <div className="alert alert-soft alert-info">
            <Trans>No books yet. Scan a book's barcode (its ISBN) to add it — then Start reading on its page.</Trans>
          </div>
        )}
        {s && !empty && (
          <>
            <Shelf title={t`Continue`} books={s.continue} />
            <Shelf title={t`To read`} books={s.toRead} />
            <Shelf
              title={plural(s.readThisYear.count, { one: `# book read in ${s.readThisYear.year}`, other: `# books read in ${s.readThisYear.year}` })}
              books={s.readThisYear.books}
            />
            {s.series.length > 0 && (
              <section className="flex flex-col gap-2">
                <h2 className="text-sm font-semibold text-base-content/70">
                  <Trans>Series</Trans>
                </h2>
                <ul className="card divide-y divide-base-300">
                  {s.series.map((c) => (
                    <li key={c.id}>
                      <a href={collectionHref(c.id)} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-base-200">
                        {c.photoId ? (
                          <img src={api.thumbnailUrl(c.photoId)} alt="" loading="lazy" className="size-10 shrink-0 rounded-field object-cover" />
                        ) : (
                          <span className="icon-[tabler--books] size-6 shrink-0 text-base-content/50" aria-hidden />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{c.name}</span>
                          <span className="block text-sm text-base-content/70">
                            {[plural(c.owned, { one: "# owned", other: "# owned" }), c.wanted ? plural(c.wanted, { one: "# wanted", other: "# wanted" }) : null].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <span className="icon-[tabler--chevron-right] size-5 shrink-0 text-base-content/40" aria-hidden />
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <Shelf title={t`Recently added`} books={s.recent} />
            {s.household.length > 1 && (
              <section className="flex flex-col gap-2">
                <h2 className="text-sm font-semibold text-base-content/70">
                  <Trans>The household this year</Trans>
                </h2>
                <ul className="card divide-y divide-base-300">
                  {s.household.map((p) => (
                    <li key={p.name} className="flex min-h-11 items-center justify-between px-4 py-2">
                      <span>{p.name}</span>
                      <span className="text-sm text-base-content/70">{plural(p.count, { one: "# book", other: "# books" })}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function Shelf({ title, books }: { title: string; books: ReadingBook[] }) {
  if (!books.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-base-content/70">{title}</h2>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {books.map((b) => (
          <li key={b.item.id}>
            <a href={itemHref(b.item.id)} className="block">
              {b.item.photoId ? (
                <img src={api.thumbnailUrl(b.item.photoId)} alt="" loading="lazy" className="aspect-[2/3] w-full rounded-box bg-base-300 object-cover" />
              ) : (
                <span className="flex aspect-[2/3] w-full items-center justify-center rounded-box bg-base-300 text-base-content/40">
                  <span className="icon-[tabler--book] size-10" />
                </span>
              )}
              <p className="mt-1 line-clamp-2 text-sm font-medium">{b.item.name}</p>
              <p className="text-xs text-base-content/70">
                {b.status === "reading" && b.progress?.percent != null
                  ? t`${ph({ percent: Math.round(b.progress.percent) })}% · ${ph({ format: t(FORMAT[b.progress.format]) })}`
                  : b.finishedOn
                    ? formatDate(b.finishedOn)
                    : b.alsoReading.length
                      ? t`${ph({ names: b.alsoReading.join(", ") })} reading`
                      : b.item.brand ?? ""}
              </p>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
