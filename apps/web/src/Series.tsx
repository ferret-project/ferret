/**
 * A collection that's a series in Hardcover or Comic Vine (server: lib/series.ts), on its page: every volume, and
 * whether it's on the shelf, wanted, on a book server, missing or not out yet. Want puts a missing one on the want
 * list; following says in the bell when a new one comes out.
 */
import type { CollectionSeriesView, SeriesHit, SeriesSource } from "@ferret/shared";
import { t, ph } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "./lib/api";
import { itemHref } from "./lib/route";

// not translated (names of services)
const SOURCE: Record<SeriesSource, string> = { hardcover: "Hardcover", comicvine: "Comic Vine" };
/** Longer than this, the list starts with only what's missing. */
const LONG = 30;

type Volume = CollectionSeriesView["volumes"][number];

const formatDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export function SeriesCard({ householdId, collectionId, collectionName, canEdit, onChanged }: { householdId: string; collectionId: string; collectionName: string; canEdit: boolean; onChanged: () => void }) {
  const qc = useQueryClient();
  const key = ["collection-series", householdId, collectionId];
  const view = useQuery({ queryKey: key, queryFn: () => api.collectionSeries(collectionId) });
  const [finding, setFinding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [all, setAll] = useState<boolean | null>(null);
  const done = (next?: CollectionSeriesView) => {
    if (next) qc.setQueryData(key, next);
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["attention"] });
    onChanged();
  };
  const follow = useMutation({ mutationFn: (followed: boolean) => api.setCollectionSeries(collectionId, { source: v!.link!.source, id: v!.link!.id, followed }), onSuccess: done });
  const clear = useMutation({ mutationFn: () => api.clearCollectionSeries(collectionId), onSuccess: () => (setRemoving(false), done()) });
  const want = useMutation({ mutationFn: (position: number) => api.wantVolume(collectionId, position), onSuccess: () => done() });
  const seen = useMutation({ mutationFn: () => api.seriesSeen(collectionId), onSuccess: () => done() });

  const v = view.data;
  if (!v || (!v.link && (!v.sources.length || !canEdit))) return null;

  if (!v.link || finding) {
    return (
      <section className="card" aria-labelledby="series-title">
        <div className="card-body gap-3 p-4 sm:p-6">
          <h2 id="series-title" className="card-title text-base">
            <span className="icon-[tabler--books] size-5" />
            <Trans>A series?</Trans>
          </h2>
          {finding ? (
            <FindSeries
              collectionId={collectionId}
              sources={v.sources}
              initial={v.link?.name ?? collectionName}
              onCancel={() => setFinding(false)}
              onPicked={(next) => (setFinding(false), done(next))}
            />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-base-content/70">
                <Trans>If this collection is a book or comic series, Ferret can list every volume — what you have, what's missing — and tell you when a new one comes out.</Trans>
              </p>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => setFinding(true)}>
                <span className="icon-[tabler--search] size-4" />
                <Trans>Find its series…</Trans>
              </button>
            </div>
          )}
        </div>
      </section>
    );
  }

  const link = v.link;
  const isMissing = (x: Volume) => x.state === "missing" || x.state === "elsewhere" || x.isNew;
  const missing = v.volumes.filter(isMissing).length;
  const out = v.volumes.filter((x) => x.state !== "coming");
  const owned = out.filter((x) => x.state === "owned").length;
  const showAll = all ?? v.volumes.length <= LONG;
  const shown = showAll ? v.volumes : v.volumes.filter(isMissing);
  const news = v.volumes.filter((x) => x.isNew).length;
  const error = follow.error ?? clear.error ?? want.error ?? seen.error ?? view.error;
  return (
    <section className="card" aria-labelledby="series-title">
      <div className="card-body gap-3 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 id="series-title" className="card-title flex items-center gap-2 text-base">
              <span className="icon-[tabler--books] size-5 text-primary" />
              {link.name.trim().toLowerCase() === collectionName.trim().toLowerCase() ? <Trans>The series</Trans> : link.name}
            </h2>
            <p className="text-sm text-base-content/70">
              {[v.author, t`${ph({ count: v.volumes.length })} on ${ph({ source: SOURCE[link.source] })}`, v.complete ? t`complete` : null].filter(Boolean).join(" · ")}
              {link.url && (
                <>
                  {" · "}
                  <a className="link tap" href={link.url} target="_blank" rel="noreferrer">
                    {t`See it on ${ph({ source: SOURCE[link.source] })}`}
                  </a>
                </>
              )}
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              {removing ? (
                <>
                  <span className="self-center text-sm"><Trans>Stop treating it as a series? Your things stay.</Trans></span>
                  <button type="button" className="btn btn-text btn-sm" onClick={() => setRemoving(false)}>
                    <Trans>Keep</Trans>
                  </button>
                  <button type="button" className="btn btn-error btn-soft btn-sm" disabled={clear.isPending} onClick={() => clear.mutate()}>
                    <Trans>Stop</Trans>
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="btn btn-text btn-sm" onClick={() => setRemoving(true)}>
                    <Trans>Not a series…</Trans>
                  </button>
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => setFinding(true)}>
                    <Trans>Change…</Trans>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        {out.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <p className="text-sm">
              <span className="font-semibold">{t`You have ${ph({ owned })} of ${ph({ count: out.length })}`}</span>
              {missing > 0 && <span className="text-base-content/70"> · {t`${ph({ missing })} missing`}</span>}
            </p>
            <span
              className="progress flex h-2"
              role="progressbar"
              aria-label={t`Volumes you have`}
              aria-valuenow={owned}
              aria-valuemin={0}
              aria-valuemax={out.length}
            >
              <span className="progress-bar progress-primary" style={{ width: `${(owned / out.length) * 100}%` }} />
            </span>
          </div>
        )}
        {canEdit && (
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input type="checkbox" className="switch switch-primary" checked={link.followed} disabled={follow.isPending} onChange={(e) => follow.mutate(e.target.checked)} />
            <span><Trans>Tell me when a new one comes out</Trans></span>
          </label>
        )}
        {news > 0 && canEdit && (
          <div className="alert alert-soft alert-info flex flex-wrap items-center justify-between gap-2 py-2">
            <span>{news === 1 ? t`A new one is out — Want it, or put it aside.` : t`${ph({ count: news })} new ones are out — Want them, or put them aside.`}</span>
            <button type="button" className="btn btn-text btn-sm" disabled={seen.isPending} onClick={() => seen.mutate()}>
              <Trans>Put aside</Trans>
            </button>
          </div>
        )}
        {error && <div className="alert alert-soft alert-error text-sm">{error.message}</div>}
        {v.volumes.length === 0 ? (
          <p className="text-base-content/70"><Trans>The series' list can't be read right now.</Trans></p>
        ) : (
          <>
            {v.volumes.length > LONG && (
              <div className="join self-start" role="group" aria-label={t`Show`}>
                <button type="button" className={`btn btn-sm join-item ${showAll ? "btn-soft" : "btn-primary"}`} aria-pressed={!showAll} onClick={() => setAll(false)}>
                  {t`Missing (${ph({ count: missing })})`}
                </button>
                <button type="button" className={`btn btn-sm join-item ${showAll ? "btn-primary" : "btn-soft"}`} aria-pressed={showAll} onClick={() => setAll(true)}>
                  {t`All (${ph({ count: v.volumes.length })})`}
                </button>
              </div>
            )}
            <ul className="divide-y divide-base-300">
              {shown.map((x) => (
                <VolumeRow key={x.position} volume={x} canEdit={canEdit} busy={want.isPending && want.variables === x.position} onWant={() => want.mutate(x.position)} />
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

function VolumeRow({ volume: x, canEdit, busy, onWant }: { volume: Volume; canEdit: boolean; busy: boolean; onWant: () => void }) {
  const place = x.label ?? String(x.position);
  const year = x.released?.slice(0, 4);
  return (
    <li className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <span className="w-10 shrink-0 text-end tabular-nums text-base-content/70">{place}</span>
      <span className="min-w-0 flex-1">
        {x.itemId ? (
          <a className="link link-hover" href={itemHref(x.itemId)}>
            {x.title}
          </a>
        ) : x.url ? (
          <a className="link link-hover" href={x.url} target="_blank" rel="noreferrer">
            {x.title}
          </a>
        ) : (
          x.title
        )}
        {year && <span className="text-base-content/70"> · {year}</span>}
        {x.isNew && <span className="badge badge-soft badge-info badge-sm ms-2"><Trans>New</Trans></span>}
      </span>
      <span className="flex items-center gap-2 text-sm">
        {x.state === "owned" && (
          <span className="badge badge-soft badge-success">
            <span className="icon-[tabler--check] size-3.5" />
            <Trans>Have it</Trans>
          </span>
        )}
        {x.state === "wanted" && <span className="badge badge-soft badge-warning"><Trans>Wanted</Trans></span>}
        {x.state === "coming" && <span className="text-base-content/70">{t`Out ${ph({ date: x.released ? formatDate(x.released) : "" })}`}</span>}
        {x.state === "elsewhere" && (
          <span className="flex items-center gap-1 text-base-content/70">
            <span className="icon-[tabler--device-tablet] size-4" aria-hidden />
            {t`On ${ph({ servers: x.servers.join(", ") })}`}
          </span>
        )}
        {x.state === "missing" && !canEdit && <span className="text-base-content/70"><Trans>Missing</Trans></span>}
        {canEdit && (x.state === "missing" || x.state === "elsewhere" || x.state === "coming") && (
          <button type="button" className="btn btn-text btn-primary btn-sm" disabled={busy} onClick={onWant} aria-label={t`Want ${ph({ title: x.title })}`}>
            {busy ? <span className="loading loading-spinner loading-xs" /> : <span className="icon-[tabler--plus] size-4" aria-hidden />}
            <Trans>Want</Trans>
          </button>
        )}
      </span>
    </li>
  );
}

function FindSeries({ collectionId, sources, initial, onCancel, onPicked }: { collectionId: string; sources: SeriesSource[]; initial: string; onCancel: () => void; onPicked: (v: CollectionSeriesView) => void }) {
  const [source, setSource] = useState<SeriesSource>(sources[0] ?? "hardcover");
  const [q, setQ] = useState(initial);
  const search = useMutation({ mutationFn: () => api.findSeries(collectionId, source, q) });
  const pick = useMutation({ mutationFn: (hit: SeriesHit) => api.setCollectionSeries(collectionId, { source: hit.source, id: hit.id, followed: true }), onSuccess: onPicked });
  if (!sources.length) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-base-content/70"><Trans>The server admin can connect Hardcover (books) or save a Comic Vine key (comics) in Settings → Server to find series.</Trans></p>
        <button type="button" className="btn btn-text btn-sm self-end" onClick={onCancel}>
          <Trans>Close</Trans>
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) search.mutate();
        }}
      >
        {sources.length > 1 && (
          <div>
            <label className="label-text" htmlFor="series-source">
              <Trans>In</Trans>
            </label>
            <select id="series-source" className="select" value={source} onChange={(e) => setSource(e.target.value as SeriesSource)}>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {SOURCE[s]}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="min-w-0 flex-1 basis-56">
          <label className="label-text" htmlFor="series-q">
            <Trans>The series' name</Trans>
          </label>
          <input id="series-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} required />
        </div>
        <button type="button" className="btn btn-text" onClick={onCancel}>
          <Trans>Cancel</Trans>
        </button>
        <button className="btn btn-primary" disabled={search.isPending}>
          {search.isPending && <span className="loading loading-spinner loading-sm" />}
          <Trans>Find</Trans>
        </button>
      </form>
      {(search.error ?? pick.error) && <div className="alert alert-soft alert-error text-sm">{(search.error ?? pick.error)!.message}</div>}
      {search.data && search.data.data.length === 0 && <p className="text-base-content/70">{t`${ph({ source: SOURCE[source] })} has no series by that name.`}</p>}
      {search.data && search.data.data.length > 0 && (
        <ul className="divide-y divide-base-300">
          {search.data.data.map((hit) => (
            <li key={`${hit.source}:${hit.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0">
                <span className="font-medium">{hit.name}</span>
                <span className="block text-sm text-base-content/70">
                  {[hit.author, hit.count != null ? t`${ph({ count: hit.count })} in it` : null, hit.about].filter(Boolean).join(" · ")}
                </span>
              </span>
              <button type="button" className="btn btn-soft btn-sm" disabled={pick.isPending} onClick={() => pick.mutate(hit)}>
                {pick.isPending && pick.variables === hit && <span className="loading loading-spinner loading-xs" />}
                <Trans>This one</Trans>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
