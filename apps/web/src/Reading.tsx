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
import { BookCopies, KIND_LABEL } from "./ReadingServers";
import { whenAgo } from "./lib/last-scanned";
import { api } from "./lib/api";
import { collectionHref, itemHref } from "./lib/route";
import { TopBar } from "./Nav";
import { t, ph, plural, msg } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { MessageDescriptor } from "@lingui/core";

const FORMAT: Record<ReadingFormat, MessageDescriptor> = { print: msg`Printed copy`, ebook: msg`E-book`, audio: msg`Audiobook` };
const STATUS: Record<ReadingStatus, MessageDescriptor> = { none: msg`Not started`, reading: msg`Reading`, finished: msg`Finished`, abandoned: msg`Didn't finish` };

/** A reading server's kind ("kavita") as its name. */
const serverName = (source: string) => KIND_LABEL[source as keyof typeof KIND_LABEL] ?? source;

const formatDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/** "Anna is reading it", "Sam finished it on Mar 3, 2026". */
/** "Reading since Dec 3", "Finished Nov 2", "Stopped Oct 1" — then its format. */
function readLine(read: ItemReading["reads"][number]) {
  const when = read.finishedOn
    ? read.outcome === "abandoned"
      ? t`Stopped ${ph({ date: formatDate(read.finishedOn) })}`
      : t`Finished ${ph({ date: formatDate(read.finishedOn) })}`
    : read.startedOn
      ? t`Reading since ${ph({ date: formatDate(read.startedOn) })}`
      : t`Reading now`;
  return `${when} · ${t(FORMAT[read.format])}`;
}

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
  /** The "how far" form shows only when asked for: progress mostly comes from the book servers. */
  const [updating, setUpdating] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const refresh = (r: ItemReading) => {
    qc.setQueryData(["reading", householdId, item.id], r);
    void qc.invalidateQueries({ queryKey: ["reading-shelves", householdId] });
  };
  // The servers that bring in this person's own progress (Kavita, Audiobookshelf with their key), and this book's copies
  // on them: a number typed by hand is replaced once they read it there. Same queries as the Book servers card and
  // BookCopies, so they're shared.
  const servers = useQuery({ queryKey: ["reading-servers", householdId], queryFn: api.readingServers, enabled: book });
  const copies = useQuery({ queryKey: ["reading-sources", householdId, item.id], queryFn: () => api.itemReadingSources(item.id), enabled: book });
  /** The servers that keep this person's place in this book in that format (so they take over a typed number). */
  const keepers = (format: ReadingFormat) => {
    const tracking = new Map((servers.data?.data ?? []).filter((s) => s.progress && s.mine).map((s) => [s.id, s.name]));
    const ids = (copies.data?.linked ?? [])
      .filter((c) => !c.goneSince && tracking.has(c.serverId) && (c.format === "audio" ? "audio" : "ebook") === format)
      .map((c) => c.serverId);
    return [...new Set(ids)].map((id) => ({ id, name: tracking.get(id)! }));
  };
  const keptBy = (format: ReadingFormat) => keepers(format).map((k) => k.name).join(", ") || null;
  /** Read the person's place from those servers now (the refresh beside "From Kavita …"). */
  const readNow = useMutation({
    mutationFn: async (format: ReadingFormat) => {
      for (const k of keepers(format)) await api.syncMyReading(k.id);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["reading", householdId, item.id] });
      void qc.invalidateQueries({ queryKey: ["reading-servers", householdId] });
      void qc.invalidateQueries({ queryKey: ["reading-shelves", householdId] });
    },
  });
  const set = useMutation({ mutationFn: (input: ReadingInput) => api.setReading(item.id, input), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (readId: string) => api.deleteRead(item.id, readId), onSuccess: (r) => (setRemoving(null), refresh(r)) });
  const r = reading.data;
  if (!book || !r?.isBook) return null;

  const shownFormat = format ?? r.progress[0]?.format ?? "print";
  const progress = r.progress.find((p) => p.format === shownFormat);
  const error = set.error ?? remove.error ?? readNow.error;
  return (
    <section className="card" aria-labelledby="reading-title">
      <div className="card-body gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="reading-title" className="card-title flex items-center gap-2 text-base">
              <span className="icon-[tabler--book] size-5 text-primary" />
              <Trans>Your reading</Trans>
              <HelpLink page="guide/reading.html" label={t`Reading`} />
            </h2>
            <p className="text-sm text-base-content/70">
              {/* The read it's on (or ended with) says the status itself: "Reading since Dec 3 · E-book". */}
              {[r.status !== "none" && r.reads[0] ? readLine(r.reads[0]) : t(STATUS[r.status]), r.timesRead > 1 ? plural(r.timesRead, { one: "read # time", other: "read # times" }) : null]
                .filter(Boolean)
                .join(" · ")}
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
          {r.status === "reading" && r.open && (
            // Pick it up where you left off, on the server (as Continue on the Reading screen).
            <a href={r.open.url} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm">
              <span className={`${r.open.format === "audio" ? "icon-[tabler--headphones]" : "icon-[tabler--player-play-filled]"} size-4`} aria-hidden />
              {r.open.format === "audio" ? t`Listen in ${ph({ server: r.open.server })}` : t`Read in ${ph({ server: r.open.server })}`}
            </a>
          )}
          {r.status === "reading" && (
            <>
              <button type="button" className={`btn btn-sm ${r.open ? "btn-soft btn-primary" : "btn-primary"}`} disabled={set.isPending} onClick={() => set.mutate({ status: "finished" })}>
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

        <BookCopies itemId={item.id} itemName={item.name} householdId={householdId} canEdit={canEdit} />

        {r.progress.length > 0 && r.status === "reading" && (
          <ul className="flex flex-col gap-2">
            {r.progress.map((p) => (
              <li key={p.format} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
                <span className="w-24 shrink-0 text-base-content/70">{t(FORMAT[p.format])}</span>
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
                <span className="basis-full ps-27 text-xs text-base-content/70">
                  {p.source === "hand"
                    ? keptBy(p.format)
                      ? t`You set it ${ph({ when: whenAgo(p.updatedAt) })} · ${ph({ server: keptBy(p.format)! })} takes over once you read it there`
                      : t`You set it ${ph({ when: whenAgo(p.updatedAt) })}`
                    : t`From ${ph({ server: serverName(p.source) })} ${ph({ when: whenAgo(p.updatedAt) })}`}
                  {keepers(p.format).length > 0 && (
                    <button
                      type="button"
                      className="btn btn-text btn-xs btn-square ms-1 align-middle"
                      aria-label={t`Read your place from ${ph({ server: keptBy(p.format)! })} now`}
                      title={t`Read your place from ${ph({ server: keptBy(p.format)! })} now`}
                      disabled={readNow.isPending}
                      onClick={() => readNow.mutate(p.format)}
                    >
                      <span className={`icon-[tabler--refresh] size-4 ${readNow.isPending && readNow.variables === p.format ? "animate-spin" : ""}`} aria-hidden />
                    </button>
                  )}
                  {!updating && (
                    <>
                      {" · "}
                      <button
                        type="button"
                        className="link link-hover tap"
                        aria-label={t`Update ${ph({ format: t(FORMAT[p.format]) })} progress`}
                        onClick={() => (setFormat(p.format), setUpdating(true))}
                      >
                        <Trans>Update</Trans>
                      </button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {r.status === "reading" && !updating && r.progress.length === 0 && (
          <button type="button" className="btn btn-text btn-sm self-start" onClick={() => setUpdating(true)}>
            <span className="icon-[tabler--percentage] size-4" aria-hidden />
            <Trans>How far are you?</Trans>
          </button>
        )}
        {r.status === "reading" && updating && (
          <form
            className="flex flex-wrap items-center gap-2 rounded-field bg-base-200 p-2"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number.parseFloat(percent);
              if (Number.isNaN(n)) return;
              set.mutate({ format: shownFormat, percent: Math.min(100, Math.max(0, n)) }, { onSuccess: () => (setPercent(""), setUpdating(false)) });
            }}
          >
            <span className="text-sm text-base-content/70">
              <Trans>How far:</Trans>
            </span>
            <div>
              <label className="sr-only" htmlFor="reading-format">
                <Trans>Copy</Trans>
              </label>
              <select id="reading-format" className="select select-sm w-auto" value={shownFormat} onChange={(e) => setFormat(e.target.value as ReadingFormat)}>
                {(Object.keys(FORMAT) as ReadingFormat[]).map((f) => (
                  <option key={f} value={f}>
                    {t(FORMAT[f])}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-1">
              <label className="sr-only" htmlFor="reading-percent">
                <Trans>How far (%)</Trans>
              </label>
              <input
                id="reading-percent"
                className="input input-sm w-20"
                type="number"
                min={0}
                max={100}
                step="any"
                inputMode="decimal"
                placeholder={progress?.percent != null ? String(Math.round(progress.percent)) : "0"}
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
              />
              <span aria-hidden>%</span>
            </div>
            <button type="button" className="btn btn-text btn-sm" onClick={() => (setPercent(""), setUpdating(false))}>
              <Trans>Cancel</Trans>
            </button>
            <button className="btn btn-soft btn-primary btn-sm" disabled={set.isPending || percent.trim() === ""}>
              <Trans>Save</Trans>
            </button>
            {progress && progress.source !== "hand" && (
              <p className="basis-full text-xs text-base-content/70">
                {t`${ph({ server: serverName(progress.source) })} keeps your place in this one: once you read on there, its number takes over again.`}
              </p>
            )}
          </form>
        )}
        {r.reads.length > 0 && (
          // Folded: the newest is already the status line; here to see earlier ones, or take a read off.
          <details className="group text-sm">
            <summary className="tap cursor-pointer text-base-content/70 hover:text-base-content">
              {plural(r.reads.length, { one: "Your read", other: "Your # reads" })}
            </summary>
            <ul className="mt-1 divide-y divide-base-300">
              {r.reads.map((read) => (
                <li key={read.id} className="flex min-h-11 flex-wrap items-center gap-2 py-1 text-sm">
                  <span className="min-w-0 flex-1">{readLine(read)}</span>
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
          </details>
        )}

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
                            {[
                              c.total ? t`${ph({ owned: c.owned })} of ${ph({ total: c.total })}` : plural(c.owned, { one: "# owned", other: "# owned" }),
                              c.wanted ? plural(c.wanted, { one: "# wanted", other: "# wanted" }) : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          {c.total ? (
                            <span className="progress mt-1 flex h-1.5 max-w-48" aria-hidden>
                              <span className="progress-bar progress-primary" style={{ width: `${Math.min(100, (c.owned / c.total) * 100)}%` }} />
                            </span>
                          ) : null}
                        </span>
                        {c.followed && <span className="icon-[tabler--bell] size-4 shrink-0 text-base-content/50" role="img" aria-label={t`Following new ones`} title={t`Following new ones`} />}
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

/** A book with no photo: its title (and author) on a plain cover, so a shelf still reads as books. */
function BlankCover({ title, author }: { title: string; author?: string | null }) {
  return (
    <span className="flex aspect-[2/3] w-full flex-col justify-between border-s-4 border-base-content/10 bg-base-300 p-2.5" aria-hidden>
      <span className="line-clamp-5 font-serif text-sm font-semibold leading-snug text-base-content/80">{title}</span>
      {author && <span className="line-clamp-2 text-xs text-base-content/70">{author}</span>}
    </span>
  );
}

function Shelf({ title, books }: { title: string; books: ReadingBook[] }) {
  const qc = useQueryClient();
  // Read the person's place in one book from the servers keeping it (the small refresh on a Continue cover).
  const readNow = useMutation({
    mutationFn: async (b: ReadingBook) => {
      for (const k of b.keptBy ?? []) await api.syncMyReading(k.id);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["reading-shelves"] }),
  });
  if (!books.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-base-content/70">{title}</h2>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(8rem,1fr))]">
        {books.map((b) => (
          <li key={b.item.id} className="relative">
            {(b.open || b.keptBy?.length) && (
              // The cover's buttons, on a cover-sized layer (siblings of the cover's link: links and buttons can't nest).
              <div className="pointer-events-none absolute inset-x-0 top-0 z-10 aspect-[2/3]">
                {b.open && (
                  // Pick it up where you left off, on the server.
                  <a
                    href={b.open.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary btn-circle pointer-events-auto absolute end-2 top-2 shadow-md"
                    aria-label={b.open.format === "audio" ? t`Listen to ${ph({ title: b.item.name })} in ${ph({ server: b.open.server })}` : t`Read ${ph({ title: b.item.name })} in ${ph({ server: b.open.server })}`}
                    title={b.open.format === "audio" ? t`Listen in ${ph({ server: b.open.server })}` : t`Read in ${ph({ server: b.open.server })}`}
                  >
                    <span className={`${b.open.format === "audio" ? "icon-[tabler--headphones]" : "icon-[tabler--player-play-filled]"} size-5`} aria-hidden />
                  </a>
                )}
                {b.keptBy?.length ? (
                  // Read the person's place from the server now (above the progress bar).
                  <button
                    type="button"
                    className="btn btn-circle btn-sm pointer-events-auto absolute start-2 bottom-4 border-0 bg-base-100/85 text-base-content shadow-sm"
                    aria-label={t`Read your place in ${ph({ title: b.item.name })} from ${ph({ server: b.keptBy.map((k) => k.name).join(", ") })} now`}
                    title={t`Read your place from ${ph({ server: b.keptBy.map((k) => k.name).join(", ") })} now`}
                    disabled={readNow.isPending}
                    onClick={() => readNow.mutate(b)}
                  >
                    <span className={`icon-[tabler--refresh] size-4 ${readNow.isPending && readNow.variables?.item.id === b.item.id ? "animate-spin" : ""}`} aria-hidden />
                  </button>
                ) : null}
              </div>
            )}
            <a href={itemHref(b.item.id)} className="block">
              <span className="relative block overflow-hidden rounded-box">
                {b.item.photoId ? (
                  <img src={api.thumbnailUrl(b.item.photoId)} alt="" loading="lazy" className="aspect-[2/3] w-full bg-base-300 object-cover" />
                ) : (
                  <BlankCover title={b.item.name} author={b.item.brand} />
                )}
                {b.status === "reading" && b.progress?.percent != null && (
                  <span className="absolute inset-x-0 bottom-0 h-1.5 bg-base-content/20" aria-hidden>
                    <span className="block h-full bg-primary" style={{ width: `${b.progress.percent}%` }} />
                  </span>
                )}
              </span>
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
