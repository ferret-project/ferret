/**
 * Kits (server: lib/kits.ts): a tag used as one — the camping gear, the emergency kit — things that go together,
 * wherever each is kept. #/kits lists them (and the tags that could be one); #/kits/:id is one kit: its things with
 * where each belongs, and Pack (each ticked thing is away with the kit), Unpack (grouped by where things go back),
 * Check the kit (Still here / Can't find it, thing by thing) and what's still to get (wanted things with its tag).
 */
import type { ItemListing, Kit } from "@ferret/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTags } from "./Catalog";
import { useRefreshAll } from "./Gone";
import { HelpLink } from "./HelpLink";
import { api } from "./lib/api";
import { useCanEdit } from "./lib/auth";
import { whenAgo } from "./lib/last-scanned";
import { itemHref, kitHref, KITS_HREF, SHOPPING_HREF, tagHref } from "./lib/route";
import { TopBar } from "./Nav";
import { t, ph, plural } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";

type Mode = "list" | "pack" | "unpack" | "check";
type KitThing = Kit["items"][number];

function Page({ title, back, children }: { title: string; back: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-base-200">
      <TopBar title={title} back={back} help={<HelpLink page="guide/kits.html" label={t`Kits`} />} />
      <main className="mx-auto flex max-w-3xl flex-col gap-4 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</main>
    </div>
  );
}

function Thumb({ item }: { item: ItemListing }) {
  return item.photoId ? (
    <img src={api.thumbnailUrl(item.photoId)} alt="" loading="lazy" className="size-12 shrink-0 rounded-field object-cover" />
  ) : (
    <span className="flex size-12 shrink-0 items-center justify-center rounded-field bg-base-200 text-base-content/40">
      <span className={`${item.isContainer ? "icon-[tabler--package]" : "icon-[tabler--box]"} size-6`} />
    </span>
  );
}

/** Where a thing belongs: "Home › Garage › Camping bin". */
export function belongsIn(item: ItemListing) {
  return [item.place, item.container?.name].filter(Boolean).join(" › ") || null;
}

/** "Packed for Camping (Yellowstone)", "Away: in the car". */
export function awayText(away: NonNullable<ItemListing["away"]>) {
  if (away.kit && away.note) return t`Packed for ${ph({ kit: away.kit.name })} (${ph({ note: away.note })})`;
  if (away.kit) return t`Packed for ${ph({ kit: away.kit.name })}`;
  return away.note ? t`Away: ${ph({ note: away.note })}` : t`Away from its place`;
}

// ── #/kits ──────────────────────────────────────────────────────────────────

export function Kits({ householdId }: { householdId: string }) {
  const canEdit = useCanEdit(householdId);
  const qc = useQueryClient();
  const kits = useQuery({ queryKey: ["kits", householdId], queryFn: api.kits });
  const tags = useTags(householdId);
  const make = useMutation({
    mutationFn: (id: string) => api.setTagKit(id, true),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["kits", householdId] });
      void qc.invalidateQueries({ queryKey: ["tags", householdId] });
      location.hash = kitHref(r.id);
    },
  });
  const list = kits.data?.data ?? [];
  const others = (tags.data ?? []).filter((g) => !g.kit && g.items > 0);
  return (
    <Page title={t`Kits`} back="#/">
      <p className="text-sm text-base-content/70">
        <Trans>A kit is things that go together — camping gear, the emergency kit, the holiday lights — wherever each is kept. Pack it and each thing shows as packed, not in its place; unpack it and Ferret says where each one goes back.</Trans>
      </p>
      {kits.isPending && <span className="loading loading-spinner mx-auto my-12 text-primary" />}
      {kits.isError && <div className="alert alert-soft alert-error">{kits.error.message}</div>}
      {list.length > 0 && (
        <ul className="card divide-y divide-base-300">
          {list.map((k) => (
            <li key={k.id}>
              <a href={kitHref(k.id)} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-base-200">
                <span className={`${k.packed ? "icon-[tabler--backpack] text-primary" : "icon-[tabler--briefcase]"} size-6 shrink-0`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base-content">{k.name}</span>
                  <span className="block truncate text-sm text-base-content/70">
                    {[
                      plural(k.things, { one: "# thing", other: "# things" }),
                      k.packed ? t`${ph({ packed: k.packed })} of ${ph({ things: k.things })} packed` : null,
                      k.toGet ? plural(k.toGet, { one: "# still to get", other: "# still to get" }) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="icon-[tabler--chevron-right] size-5 shrink-0 text-base-content/40" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      )}
      {kits.data && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-base-content/70"><Trans>Make a kit from a tag</Trans></h2>
          {others.length === 0 ? (
            <div className="alert alert-soft alert-info">
              <Trans>Tag the things that go together (Camping, Emergency kit…) — then make that tag a kit here or on its page.</Trans>
            </div>
          ) : (
            <ul className="card divide-y divide-base-300">
              {others.map((g) => (
                <li key={g.id} className="flex min-h-12 flex-wrap items-center gap-3 px-4 py-2">
                  <a href={tagHref(g.name)} className="tap min-w-0 flex-1 truncate hover:underline">
                    <span className="icon-[tabler--tag] me-2 size-4 align-[-2px] text-base-content/50" aria-hidden />
                    {g.name}
                    <span className="ms-2 text-sm text-base-content/70">{plural(g.items, { one: "# thing", other: "# things" })}</span>
                  </a>
                  {canEdit && (
                    <button type="button" className="btn btn-soft btn-sm" disabled={make.isPending} onClick={() => make.mutate(g.id)}>
                      <Trans>Use as a kit</Trans>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {make.isError && <p className="text-sm text-error">{make.error.message}</p>}
        </section>
      )}
    </Page>
  );
}

// ── On a tag's page ─────────────────────────────────────────────────────────

/** "Use as a kit" (writers), or "Open the kit" when it is one. */
export function TagKitButton({ tag, householdId }: { tag: string; householdId: string }) {
  const canEdit = useCanEdit(householdId);
  const qc = useQueryClient();
  const tags = useTags(householdId);
  const found = tags.data?.find((g) => g.name.toLowerCase() === tag.toLowerCase());
  const make = useMutation({
    mutationFn: (id: string) => api.setTagKit(id, true),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["tags", householdId] });
      void qc.invalidateQueries({ queryKey: ["kits", householdId] });
      location.hash = kitHref(r.id);
    },
  });
  if (!found) return null;
  if (found.kit)
    return (
      <a href={kitHref(found.id)} className="btn btn-soft btn-sm">
        <span className="icon-[tabler--backpack] size-4" />
        <Trans>Open the kit</Trans>
      </a>
    );
  if (!canEdit) return null;
  return (
    <button type="button" className="btn btn-soft btn-sm" disabled={make.isPending} onClick={() => make.mutate(found.id)} title={t`Pack it, unpack it and check it's all there`}>
      <span className="icon-[tabler--backpack] size-4" />
      <Trans>Use as a kit</Trans>
    </button>
  );
}

// ── #/kits/:id ──────────────────────────────────────────────────────────────

export function KitScreen({ householdId, id }: { householdId: string; id: string }) {
  const canEdit = useCanEdit(householdId);
  const qc = useQueryClient();
  const refreshAll = useRefreshAll(householdId);
  const key = ["kit", householdId, id];
  const kit = useQuery({ queryKey: key, queryFn: () => api.kit(id) });
  const [mode, setMode] = useState<Mode>("list");
  const apply = (k: Kit) => {
    qc.setQueryData(key, k);
    void qc.invalidateQueries({ queryKey: ["kits", householdId] });
    void refreshAll();
  };
  const k = kit.data;

  return (
    <Page title={k?.name ?? t`Kit`} back={mode === "list" ? KITS_HREF : kitHref(id)}>
      {kit.isPending && <span className="loading loading-spinner mx-auto my-12 text-primary" />}
      {kit.isError && <div className="alert alert-soft alert-error">{kit.error.message}</div>}
      {k && mode === "list" && <KitOverview kit={k} canEdit={canEdit} householdId={householdId} onMode={setMode} onChange={apply} />}
      {k && mode === "pack" && <PackKit kit={k} onChange={apply} onDone={() => setMode("list")} />}
      {k && mode === "unpack" && <UnpackKit kit={k} onChange={apply} onDone={() => setMode("list")} />}
      {k && mode === "check" && <CheckKit kit={k} householdId={householdId} onChange={apply} onDone={() => setMode("list")} />}
    </Page>
  );
}

function KitOverview({ kit, canEdit, householdId, onMode, onChange }: { kit: Kit; canEdit: boolean; householdId: string; onMode: (m: Mode) => void; onChange: (k: Kit) => void }) {
  const qc = useQueryClient();
  const stop = useMutation({
    mutationFn: () => api.setTagKit(kit.id, false),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["kits", householdId] });
      void qc.invalidateQueries({ queryKey: ["tags", householdId] });
      location.hash = KITS_HREF;
    },
  });
  const [confirmStop, setConfirmStop] = useState(false);
  return (
    <>
      <section className="card">
        <div className="card-body gap-3">
          <p>
            {plural(kit.things, { one: "# thing", other: "# things" })}
            {kit.packed > 0 && <> · <span className="font-medium text-primary">{t`${ph({ packed: kit.packed })} of ${ph({ things: kit.things })} packed`}</span></>}
            {kit.packedNote && <> · {kit.packedNote}</>}
          </p>
          <p className="text-sm text-base-content/70">
            {kit.checkedAt ? t`Last checked ${ph({ when: whenAgo(kit.checkedAt) })}` : t`Never checked`}
            {" · "}
            <a href={tagHref(kit.name)} className="tap link link-hover"><Trans>Everything tagged {kit.name}</Trans></a>
          </p>
          {canEdit && kit.things > 0 && (
            <div className="flex flex-wrap gap-2">
              {kit.packed < kit.things && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => onMode("pack")}>
                  <span className="icon-[tabler--backpack] size-4" />
                  {kit.packed ? <Trans>Pack the rest</Trans> : <Trans>Pack</Trans>}
                </button>
              )}
              {kit.packed > 0 && (
                <button type="button" className={`btn btn-sm ${kit.packed === kit.things ? "btn-primary" : "btn-soft"}`} onClick={() => onMode("unpack")}>
                  <span className="icon-[tabler--package-export] size-4" />
                  <Trans>Unpack</Trans>
                </button>
              )}
              <button type="button" className="btn btn-soft btn-sm" onClick={() => onMode("check")}>
                <span className="icon-[tabler--list-check] size-4" />
                <Trans>Check the kit</Trans>
              </button>
            </div>
          )}
        </div>
      </section>
      {kit.things === 0 && (
        <div className="alert alert-soft alert-info">
          <Trans>Nothing in it yet. Tag things {kit.name} to put them in the kit.</Trans>
        </div>
      )}
      {kit.items.length > 0 && (
        <ul className="card divide-y divide-base-300">
          {kit.items.map((it) => (
            <li key={it.id}>
              <a href={itemHref(it.id)} className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-base-200">
                <Thumb item={it} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-base-content">
                    {it.name}
                    {it.quantity > 1 && <span className="font-normal text-base-content/70"> ×{it.quantity}</span>}
                  </span>
                  <span className="block truncate text-sm text-base-content/70">{belongsIn(it) ?? t`No place set`}</span>
                </span>
                <ThingBadge item={it} />
              </a>
            </li>
          ))}
        </ul>
      )}
      <StillToGet kit={kit} canEdit={canEdit} onChange={onChange} />
      {canEdit && (
        <div className="flex justify-end">
          {confirmStop ? (
            <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
              <span className="text-base-content/70"><Trans>Keep the tag, stop using it as a kit?</Trans></span>
              <button type="button" className="btn btn-text btn-sm" onClick={() => setConfirmStop(false)}><Trans>Cancel</Trans></button>
              <button type="button" className="btn btn-soft btn-sm" disabled={stop.isPending} onClick={() => stop.mutate()}><Trans>Stop using as a kit</Trans></button>
            </div>
          ) : (
            <button type="button" className="tap link link-hover text-sm text-base-content/70" onClick={() => setConfirmStop(true)}>
              <Trans>Stop using as a kit</Trans>
            </button>
          )}
        </div>
      )}
    </>
  );
}

function ThingBadge({ item }: { item: KitThing }) {
  if (item.packed)
    return (
      <span className="badge badge-soft badge-primary shrink-0">
        <span className="icon-[tabler--backpack] size-4" />
        <Trans>Packed</Trans>
      </span>
    );
  if (item.missingSince)
    return (
      <span className="badge badge-soft badge-warning shrink-0">
        <span className="icon-[tabler--map-pin-question] size-4" />
        <Trans>Can't find it</Trans>
      </span>
    );
  if (item.away) return <span className="badge badge-soft badge-info max-w-40 shrink-0 truncate">{awayText(item.away)}</span>;
  return null;
}

/** Wanted things with the kit's tag: on the Shopping list too; add one by name. */
function StillToGet({ kit, canEdit, onChange }: { kit: Kit; canEdit: boolean; onChange: (k: Kit) => void }) {
  const [name, setName] = useState("");
  const add = useMutation({
    mutationFn: async (n: string) => {
      await api.createItem({ name: n, wanted: true, tags: [kit.name] });
      return api.kit(kit.id);
    },
    onSuccess: (k) => {
      setName("");
      onChange(k);
    },
  });
  if (!kit.wanted.length && !canEdit) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-base-content/70"><Trans>Still to get</Trans></h2>
      {kit.wanted.length > 0 && (
        <ul className="card divide-y divide-base-300">
          {kit.wanted.map((it) => (
            <li key={it.id}>
              <a href={itemHref(it.id)} className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-base-200">
                <span className="icon-[tabler--shopping-cart] size-5 shrink-0 text-base-content/50" aria-hidden />
                <span className="min-w-0 flex-1 truncate">
                  {it.name}
                  {it.quantity > 1 && <span className="text-base-content/70"> ×{it.quantity}</span>}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {kit.wanted.length > 0 && (
        <p className="text-sm text-base-content/70">
          <Trans>They're on the <a href={SHOPPING_HREF} className="link link-hover">Shopping list</a> too — ticked off there as bought, each joins the kit.</Trans>
        </p>
      )}
      {canEdit && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) add.mutate(name.trim());
          }}
        >
          <label className="input min-w-0 flex-1 basis-48 gap-2">
            <span className="icon-[tabler--plus] my-auto size-5 shrink-0 text-base-content/70" />
            <input className="grow" value={name} onChange={(e) => setName(e.target.value)} placeholder={t`Something the kit still needs…`} aria-label={t`Something the kit still needs`} maxLength={200} />
          </label>
          <button type="submit" className="btn btn-soft" disabled={!name.trim() || add.isPending}><Trans>Add</Trans></button>
        </form>
      )}
      {add.isError && <p className="text-sm text-error">{add.error.message}</p>}
    </section>
  );
}

/** A sticky progress card: "3 of 12 packed" with its bar, and the screen's main button. */
function Progress({ done, total, label, children }: { done: number; total: number; label: string; children?: React.ReactNode }) {
  return (
    <section className="card sticky top-[4.25rem] z-[5]">
      <div className="card-body gap-2 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium" aria-live="polite">{label}</p>
          {children}
        </div>
        <progress className="progress progress-primary w-full" value={done} max={Math.max(total, 1)} aria-label={label} />
      </div>
    </section>
  );
}

function Row({ item, sub, children }: { item: KitThing; sub?: string | null; children?: React.ReactNode }) {
  return (
    <li className="card">
      <div className="card-body flex-row flex-wrap items-center gap-3 p-3">
        <a href={itemHref(item.id)} className="flex min-w-0 flex-1 basis-48 items-center gap-3">
          <Thumb item={item} />
          <span className="min-w-0">
            <span className="block truncate font-medium text-base-content">
              {item.name}
              {item.quantity > 1 && <span className="font-normal text-base-content/70"> ×{item.quantity}</span>}
            </span>
            {sub && <span className="block truncate text-sm text-base-content/70">{sub}</span>}
          </span>
        </a>
        <div className="flex flex-wrap justify-end gap-2">{children}</div>
      </div>
    </li>
  );
}

function PackKit({ kit, onChange, onDone }: { kit: Kit; onChange: (k: Kit) => void; onDone: () => void }) {
  const [note, setNote] = useState(kit.packedNote ?? "");
  const pack = useMutation({ mutationFn: (itemIds?: string[]) => api.packKit(kit.id, { itemIds, note: note.trim() || null }), onSuccess: onChange });
  const unpack = useMutation({ mutationFn: (itemId: string) => api.unpackKit(kit.id, { itemIds: [itemId] }), onSuccess: onChange });
  const toPack = kit.items.filter((i) => !i.packed);
  const packed = kit.items.filter((i) => i.packed);
  const busy = pack.isPending || unpack.isPending;
  return (
    <>
      <Progress done={kit.packed} total={kit.things} label={t`${ph({ packed: kit.packed })} of ${ph({ things: kit.things })} packed`}>
        <button type="button" className={`btn btn-sm ${toPack.length ? "btn-soft" : "btn-primary"}`} onClick={onDone}>
          <Trans>Done</Trans>
        </button>
      </Progress>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium"><Trans>What's it packed for? (optional)</Trans></span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t`Yellowstone trip`} maxLength={200} />
      </label>
      <p className="text-sm text-base-content/70">
        <Trans>Tick each thing as it goes in. It then shows as packed — on its page, in search and in Ask Ferret — and its place stays where it goes back. A box takes what's in it along.</Trans>
      </p>
      {pack.isError && <p className="text-sm text-error">{pack.error.message}</p>}
      {toPack.length > 0 && (
        <ul className="flex flex-col gap-3">
          {toPack.map((it) => (
            <Row key={it.id} item={it} sub={[belongsIn(it), it.away ? awayText(it.away) : null, it.missingSince ? t`Nobody can find it` : null].filter(Boolean).join(" · ")}>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => pack.mutate([it.id])}>
                <span className="icon-[tabler--check] size-4" />
                <Trans>Packed</Trans>
              </button>
            </Row>
          ))}
        </ul>
      )}
      {toPack.length > 1 && (
        <button type="button" className="btn btn-soft self-start" disabled={busy} onClick={() => pack.mutate(undefined)}>
          {plural(toPack.length, { one: "Pack the last one", other: "Pack all # that are left" })}
        </button>
      )}
      {toPack.length === 0 && (
        <div className="alert alert-soft alert-success flex items-center gap-3">
          <span className="icon-[tabler--circle-check] size-6 shrink-0" />
          <Trans>Everything in {kit.name} is packed.</Trans>
        </div>
      )}
      {packed.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-base-content/70"><Trans>Packed</Trans></h2>
          <ul className="flex flex-col gap-3">
            {packed.map((it) => (
              <Row key={it.id} item={it} sub={belongsIn(it)}>
                <button type="button" className="btn btn-text btn-sm" disabled={busy} onClick={() => unpack.mutate(it.id)}>
                  <Trans>Undo</Trans>
                </button>
              </Row>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function UnpackKit({ kit, onChange, onDone }: { kit: Kit; onChange: (k: Kit) => void; onDone: () => void }) {
  const unpack = useMutation({ mutationFn: (itemIds?: string[]) => api.unpackKit(kit.id, { itemIds }), onSuccess: onChange });
  const packed = kit.items.filter((i) => i.packed);
  // Grouped by where things go back, so putting away is one walk round the house.
  const groups = new Map<string, KitThing[]>();
  for (const it of packed) {
    const where = belongsIn(it) ?? t`No place set`;
    groups.set(where, [...(groups.get(where) ?? []), it]);
  }
  // Counted from what was packed when unpacking began.
  const [started] = useState(packed.length);
  const back = Math.max(0, started - packed.length);
  return (
    <>
      <Progress done={back} total={started} label={t`${ph({ back })} of ${ph({ started })} put back`}>
        <button type="button" className={`btn btn-sm ${packed.length ? "btn-soft" : "btn-primary"}`} onClick={onDone}>
          <Trans>Done</Trans>
        </button>
      </Progress>
      <p className="text-sm text-base-content/70"><Trans>Here's where each thing goes back. Tap Put back as you go.</Trans></p>
      {unpack.isError && <p className="text-sm text-error">{unpack.error.message}</p>}
      {[...groups.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([where, list]) => (
          <section key={where} className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-base-content/70">
              <span className="icon-[tabler--map-pin] size-4" aria-hidden />
              {where}
            </h2>
            <ul className="flex flex-col gap-3">
              {list.map((it) => (
                <Row key={it.id} item={it} sub={it.isContainer && it.contents ? plural(it.contents, { one: "With # thing inside", other: "With # things inside" }) : null}>
                  <button type="button" className="btn btn-primary btn-sm" disabled={unpack.isPending} onClick={() => unpack.mutate([it.id])}>
                    <span className="icon-[tabler--arrow-back-up] size-4" />
                    <Trans>Put back</Trans>
                  </button>
                </Row>
              ))}
            </ul>
          </section>
        ))}
      {packed.length > 1 && (
        <button type="button" className="btn btn-soft self-start" disabled={unpack.isPending} onClick={() => unpack.mutate(undefined)}>
          <Trans>Put everything back</Trans>
        </button>
      )}
      {packed.length === 0 && (
        <div className="alert alert-soft alert-success flex items-center gap-3">
          <span className="icon-[tabler--circle-check] size-6 shrink-0" />
          <Trans>Everything in {kit.name} is back where it belongs.</Trans>
        </div>
      )}
    </>
  );
}

function CheckKit({ kit, householdId, onChange, onDone }: { kit: Kit; householdId: string; onChange: (k: Kit) => void; onDone: () => void }) {
  const refreshAll = useRefreshAll(householdId);
  const [outcomes, setOutcomes] = useState<Record<string, "here" | "missing">>({});
  const mark = useMutation({
    mutationFn: async ({ id, result }: { id: string; result: "here" | "missing" }) => {
      if (result === "here") await api.markSeen(id);
      else await api.markMissing(id);
      return { id, result };
    },
    onSuccess: ({ id, result }) => {
      setOutcomes((o) => ({ ...o, [id]: result }));
      void refreshAll();
    },
  });
  const finish = useMutation({
    mutationFn: () => {
      const values = Object.values(outcomes);
      return api.kitChecked(kit.id, { here: values.filter((v) => v === "here").length, missing: values.filter((v) => v === "missing").length });
    },
    onSuccess: (k) => {
      onChange(k);
      onDone();
    },
  });
  const done = Object.keys(outcomes).length;
  const left = kit.items.filter((i) => !outcomes[i.id]);
  const checked = kit.items.filter((i) => outcomes[i.id]);
  return (
    <>
      <Progress done={done} total={kit.items.length} label={t`${ph({ done })} of ${ph({ total: kit.items.length })} checked`}>
        <button type="button" className={`btn btn-sm ${left.length ? "btn-soft" : "btn-primary"}`} disabled={finish.isPending || done === 0} onClick={() => finish.mutate()}>
          {left.length ? t`Finish now` : t`Finish the check`}
        </button>
      </Progress>
      <p className="text-sm text-base-content/70">
        <Trans>Go through the kit and check each thing is there. Each one checked shows when it was last seen; anything you can't find goes on the Can't find list.</Trans>
      </p>
      {(mark.isError || finish.isError) && <p className="text-sm text-error">{(mark.error ?? finish.error)!.message}</p>}
      {left.length > 0 && (
        <ul className="flex flex-col gap-3">
          {left.map((it) => (
            <Row key={it.id} item={it} sub={[belongsIn(it), it.packed ? t`Packed` : null].filter(Boolean).join(" · ")}>
              <button type="button" className="btn btn-primary btn-sm" disabled={mark.isPending} onClick={() => mark.mutate({ id: it.id, result: "here" })}>
                <span className="icon-[tabler--check] size-4" />
                <Trans>It's there</Trans>
              </button>
              <button type="button" className="btn btn-soft btn-warning btn-sm" disabled={mark.isPending} onClick={() => mark.mutate({ id: it.id, result: "missing" })}>
                <span className="icon-[tabler--map-pin-question] size-4" />
                <Trans>Can't find it</Trans>
              </button>
            </Row>
          ))}
        </ul>
      )}
      {checked.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-base-content/70"><Trans>Checked</Trans></h2>
          <ul className="flex flex-col gap-3">
            {checked.map((it) => (
              <Row key={it.id} item={it}>
                {outcomes[it.id] === "here" ? (
                  <span className="badge badge-soft badge-success"><span className="icon-[tabler--check] size-4" /><Trans>There</Trans></span>
                ) : (
                  <span className="badge badge-soft badge-warning"><span className="icon-[tabler--map-pin-question] size-4" /><Trans>Can't find it</Trans></span>
                )}
              </Row>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
