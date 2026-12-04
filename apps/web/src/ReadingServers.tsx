/**
 * The household's e-book, comic and audiobook servers (server: lib/reading-servers.ts): Settings → Household's
 * "Book servers" card (connect, sync, disconnect), a book's copies on them on its page ("Also on Kavita", Open), and
 * "Already on Calibre" when an ISBN is scanned. Ferret only reads their catalogs; books open on the server itself.
 */
import type { ReadingServerInput, ReadingServerKind, ReadingServerSummary, ReadingSourceView } from "@ferret/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import { HelpLink } from "./HelpLink";
import { api } from "./lib/api";
import { whenAgo } from "./lib/last-scanned";
import { t, ph, plural, msg } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { MessageDescriptor } from "@lingui/core";

const KINDS: { kind: ReadingServerKind; label: string; signIn: "key" | "password" | "optional-password" | "key-or-password"; hint: MessageDescriptor }[] = [
  { kind: "calibre", label: "Calibre", signIn: "optional-password", hint: msg`Calibre's content server (Connect/share → Start Content server). A user name and password only if you turned sign-in on (Basic, not Digest).` },
  { kind: "kavita", label: "Kavita", signIn: "key", hint: msg`Your API key: Kavita → Settings → Account → API Key.` },
  { kind: "audiobookshelf", label: "Audiobookshelf", signIn: "key", hint: msg`An API key: Audiobookshelf → Settings → API Keys (or your user's token under Settings → Users).` },
  { kind: "komga", label: "Komga", signIn: "key-or-password", hint: msg`An API key (Komga → Account → API keys), or your email and password.` },
  { kind: "calibre-web", label: "Calibre-Web", signIn: "password", hint: msg`Your user name and password (OPDS must be on: Admin → Edit Basic Configuration → Feature Configuration).` },
  { kind: "calibre-web-automated", label: "Calibre-Web-Automated", signIn: "password", hint: msg`Your user name and password.` },
  { kind: "booklore", label: "BookLore", signIn: "password", hint: msg`An OPDS user (BookLore → Settings → OPDS) and its password.` },
  { kind: "opds", label: "OPDS", signIn: "optional-password", hint: msg`The feed's own address, and a user name and password if it asks for one.` },
];
// not translated
export const KIND_LABEL = Object.fromEntries(KINDS.map((k) => [k.kind, k.label])) as Record<ReadingServerKind, string>;

const FORMAT: Record<ReadingSourceView["format"], MessageDescriptor> = { ebook: msg`E-book`, comic: msg`Comic`, audio: msg`Audiobook`, pdf: msg`PDF` };

// ── Settings → Household ────────────────────────────────────────────────────

export function ReadingServersCard({ householdId, canManage }: { householdId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const state = useQuery({ queryKey: ["reading-servers", householdId], queryFn: api.readingServers });
  const [editing, setEditing] = useState<ReadingServerSummary | "new" | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["reading-servers", householdId] });
  const done = () => {
    setEditing(null);
    refresh();
  };
  if (!state.data?.available) return null;
  const servers = state.data.data;
  if (!servers.length && !canManage) return null;
  return (
    <section className="card" aria-labelledby="reading-servers-title">
      <div className="card-body gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-64 space-y-1">
            <h2 id="reading-servers-title" className="card-title flex items-center gap-2 text-base">
              <span className="icon-[tabler--books] size-5 text-primary" />
              <Trans>Book servers</Trans>
              <HelpLink page="guide/reading.html#your-book-servers" label={t`Book servers`} />
            </h2>
            <p className="text-sm text-base-content/70">
              <Trans>Your e-books, comics and audiobooks on Calibre, Kavita, Komga, Audiobookshelf or another OPDS server show on the books you own here, with a link to read or listen there. Ferret only reads their catalogs.</Trans>
            </p>
          </div>
          {canManage && !editing && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing("new")}>
              <Trans>Connect…</Trans>
            </button>
          )}
        </div>
        {servers.length > 0 && (
          <ul className="divide-y divide-base-300">
            {servers.map((s) =>
              editing !== "new" && editing?.id === s.id ? (
                <li key={s.id} className="py-3 first:pt-0 last:pb-0">
                  <ServerForm server={s} local={state.data.local} onDone={done} onCancel={() => setEditing(null)} />
                </li>
              ) : (
                <ServerRow key={s.id} server={s} canManage={canManage} onChange={() => setEditing(s)} onChanged={refresh} />
              ),
            )}
          </ul>
        )}
        {editing === "new" && <ServerForm server={null} local={state.data.local} onDone={done} onCancel={() => setEditing(null)} />}
      </div>
    </section>
  );
}

function ServerRow({ server: s, canManage, onChange, onChanged }: { server: ReadingServerSummary; canManage: boolean; onChange: () => void; onChanged: () => void }) {
  const sync = useMutation({ mutationFn: () => api.syncReadingServer(s.id), onSuccess: onChanged });
  const kind = KIND_LABEL[s.kind];
  return (
    <li className="flex flex-col gap-2 py-3 text-sm first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-56">
          <p className="font-medium">
            {s.name}
            <span className="ms-2 font-normal text-base-content/70">{[s.name === kind ? null : kind, s.version].filter(Boolean).join(" ")}</span>
          </p>
          <p className="text-base-content/70">
            {[
              s.titles != null ? plural(s.titles, { one: "# title", other: "# titles" }) : null,
              plural(s.linked, { one: "# on your books", other: "# on your books" }),
              s.toCheck ? plural(s.toCheck, { one: "# to check", other: "# to check" }) : null,
              s.lastSyncAt ? t`synced ${ph({ when: whenAgo(s.lastSyncAt) })}` : t`reading its catalog…`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {canManage && (
          <div className="flex gap-1">
            <button
              type="button"
              className="btn btn-text btn-sm btn-square"
              aria-label={t`Sync ${ph({ server: s.name })} now`}
              title={t`Sync now`}
              disabled={sync.isPending}
              onClick={() => sync.mutate()}
            >
              <span className={`icon-[tabler--refresh] size-5 ${sync.isPending ? "animate-spin" : ""}`} />
            </button>
            <button type="button" className="btn btn-soft btn-sm" onClick={onChange}>
              <Trans>Change…</Trans>
            </button>
          </div>
        )}
      </div>
      {s.lastError && <div className="alert alert-soft alert-warning py-2 text-sm">{s.lastError}</div>}
      {sync.error && <div className="alert alert-soft alert-error text-sm">{sync.error.message}</div>}
      {s.progress && <MyAccount server={s} onChanged={onChanged} />}
    </li>
  );
}

/** The person's own account there: their key brings their progress, and "Finished it" marks it read there too. */
function MyAccount({ server: s, onChanged }: { server: ReadingServerSummary; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const connect = useMutation({ mutationFn: (key: string) => api.connectMyReadingAccount(s.id, key), onSuccess: () => (setAdding(false), onChanged()) });
  const sync = useMutation({ mutationFn: () => api.syncMyReading(s.id), onSuccess: onChanged });
  const forget = useMutation({ mutationFn: () => api.forgetMyReadingAccount(s.id), onSuccess: () => (setConfirmOff(false), onChanged()) });
  const error = connect.error ?? sync.error ?? forget.error;
  const kind = KIND_LABEL[s.kind];
  return (
    <div className="flex flex-col gap-2 rounded-field bg-base-200 px-3 py-2">
      {s.mine ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="min-w-0 flex-1 basis-56">
            <span className="icon-[tabler--user-check] me-1.5 size-4 align-[-3px] text-success" aria-hidden />
            {t`Your progress comes from here`}
            <span className="text-base-content/70">
              {s.mine.user ? ` · ${s.mine.user}` : ""}
              {s.mine.lastSyncAt ? ` · ${whenAgo(s.mine.lastSyncAt)}` : ""}
            </span>
          </p>
          {confirmOff ? (
            <div className="flex flex-wrap items-center gap-1">
              <span><Trans>Forget your key? What it brought into your reading stays.</Trans></span>
              <button type="button" className="btn btn-text btn-sm" onClick={() => setConfirmOff(false)}>
                <Trans>Keep</Trans>
              </button>
              <button type="button" className="btn btn-error btn-soft btn-sm" disabled={forget.isPending} onClick={() => forget.mutate()}>
                <Trans>Forget it</Trans>
              </button>
            </div>
          ) : (
            <div className="flex gap-1">
              <button type="button" className="btn btn-text btn-sm" onClick={() => setConfirmOff(true)}>
                <Trans>Forget my key…</Trans>
              </button>
              <button type="button" className="btn btn-text btn-sm btn-square" aria-label={t`Read my progress now`} title={t`Read my progress now`} disabled={sync.isPending} onClick={() => sync.mutate()}>
                <span className={`icon-[tabler--refresh] size-5 ${sync.isPending ? "animate-spin" : ""}`} />
              </button>
            </div>
          )}
          {s.mine.lastError && <div className="alert alert-soft alert-warning w-full py-2 text-sm">{s.mine.lastError}</div>}
        </div>
      ) : adding ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const key = String(new FormData(e.currentTarget).get("key") ?? "").trim();
            if (key) connect.mutate(key);
          }}
        >
          <div className="min-w-0 flex-1 basis-56">
            <label className="label-text" htmlFor={`my-key-${s.id}`}>
              {t`Your own ${ph({ server: kind })} API key`}
            </label>
            <input id={`my-key-${s.id}`} name="key" type="password" autoComplete="off" className="input" required />
          </div>
          <button type="button" className="btn btn-text" onClick={() => setAdding(false)}>
            <Trans>Cancel</Trans>
          </button>
          <button className="btn btn-primary" disabled={connect.isPending}>
            {connect.isPending && <span className="loading loading-spinner loading-sm" />}
            <Trans>Connect</Trans>
          </button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 flex-1 basis-56 text-base-content/70">{t`Your own ${ph({ server: kind })} account brings your progress into your reading, and Finished it marks it read there too.`}</p>
          <button type="button" className="btn btn-text btn-primary btn-sm" onClick={() => setAdding(true)}>
            <Trans>Connect your account…</Trans>
          </button>
        </div>
      )}
      {error && <div className="alert alert-soft alert-error text-sm">{error.message}</div>}
    </div>
  );
}

function ServerForm({ server, local, onDone, onCancel }: { server: ReadingServerSummary | null; local: boolean; onDone: () => void; onCancel: () => void }) {
  const [kind, setKind] = useState<ReadingServerKind>(server?.kind ?? "calibre");
  const [usePassword, setUsePassword] = useState(server?.signIn.kind === "password");
  const info = KINDS.find((k) => k.kind === kind)!;
  const save = useMutation({
    mutationFn: (input: ReadingServerInput) => (server ? api.updateReadingServer(server.id, input) : api.connectReadingServer(input)),
    onSuccess: onDone,
  });
  const [confirmOff, setConfirmOff] = useState(false);
  const off = useMutation({ mutationFn: () => api.removeReadingServer(server!.id), onSuccess: onDone });
  const askKey = info.signIn === "key" || (info.signIn === "key-or-password" && !usePassword);
  const askPassword = info.signIn === "password" || (info.signIn === "key-or-password" && usePassword) || (info.signIn === "optional-password" && usePassword);
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (n: string) => String(f.get(n) ?? "").trim();
    save.mutate({
      kind,
      url: text("url"),
      ...(text("name") ? { name: text("name") } : {}),
      ...(askKey && text("key") ? { key: text("key") } : {}),
      ...(askPassword && text("username") ? { username: text("username"), password: String(f.get("password") ?? "") } : {}),
    });
  }
  return (
    <form className="flex flex-col gap-3 rounded-box border border-base-300 p-3" onSubmit={onSubmit}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="label-text" htmlFor="rs-kind">
            <Trans>Server</Trans>
          </label>
          <select id="rs-kind" className="select" value={kind} onChange={(e) => setKind(e.target.value as ReadingServerKind)}>
            {KINDS.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.kind === "opds" ? t`Another OPDS feed` : k.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label-text" htmlFor="rs-name">
            <Trans>Name (optional)</Trans>
          </label>
          <input id="rs-name" name="name" className="input" maxLength={60} defaultValue={server?.name ?? ""} placeholder={info.label} />
        </div>
      </div>
      <div>
        <label className="label-text" htmlFor="rs-url">
          <Trans>Address</Trans>
        </label>
        <input id="rs-url" name="url" type="url" className="input" required defaultValue={server?.url ?? ""} placeholder="https://books.example.com" />
        {!local && (
          <p className="mt-1 text-xs text-base-content/70">
            <Trans>An address on this server's own network can only be connected by whoever runs this Ferret.</Trans>
          </p>
        )}
      </div>
      <p className="text-sm text-base-content/70">{t(info.hint)}</p>
      {(info.signIn === "key-or-password" || info.signIn === "optional-password") && (
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" className="checkbox checkbox-primary checkbox-sm" checked={usePassword} onChange={(e) => setUsePassword(e.target.checked)} />
          {info.signIn === "key-or-password" ? <Trans>Sign in with a user name and password instead</Trans> : <Trans>It asks for a user name and password</Trans>}
        </label>
      )}
      {askKey && (
        <div>
          <label className="label-text" htmlFor="rs-key">
            <Trans>API key</Trans>
          </label>
          <input id="rs-key" name="key" type="password" autoComplete="off" className="input" required={!server || server.signIn.kind !== "key"} placeholder={server?.signIn.kind === "key" ? t`Saved — leave empty to keep it` : ""} />
        </div>
      )}
      {askPassword && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label-text" htmlFor="rs-user">
              <Trans>User name</Trans>
            </label>
            <input id="rs-user" name="username" autoComplete="off" className="input" required defaultValue={server?.signIn.kind === "password" ? server.signIn.username : ""} />
          </div>
          <div>
            <label className="label-text" htmlFor="rs-password">
              <Trans>Password</Trans>
            </label>
            <input id="rs-password" name="password" type="password" autoComplete="off" className="input" placeholder={server?.signIn.kind === "password" ? t`Saved — leave empty to keep it` : ""} />
          </div>
          <p className="text-xs text-base-content/70 sm:col-span-2">
            <Trans>A user of its own for Ferret, allowed only to read, is best. Ferret keeps it sealed and never shows it again.</Trans>
          </p>
        </div>
      )}
      {(save.error ?? off.error) && <div className="alert alert-soft alert-error text-sm">{(save.error ?? off.error)!.message}</div>}
      {confirmOff ? (
        <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
          <span><Trans>Disconnect? Its titles go from your books; your reading stays.</Trans></span>
          <button type="button" className="btn btn-text btn-sm" onClick={() => setConfirmOff(false)}>
            <Trans>Keep</Trans>
          </button>
          <button type="button" className="btn btn-error btn-soft btn-sm" disabled={off.isPending} onClick={() => off.mutate()}>
            <Trans>Disconnect</Trans>
          </button>
        </div>
      ) : (
      <div className="flex flex-wrap justify-end gap-2">
        {server && (
          <button type="button" className="btn btn-text btn-error me-auto" onClick={() => setConfirmOff(true)}>
            <Trans>Disconnect…</Trans>
          </button>
        )}
        <button type="button" className="btn btn-text" onClick={onCancel}>
          <Trans>Cancel</Trans>
        </button>
        <button className="btn btn-primary" disabled={save.isPending}>
          {save.isPending && <span className="loading loading-spinner loading-sm" />}
          {server ? <Trans>Save</Trans> : <Trans>Connect</Trans>}
        </button>
      </div>
      )}
    </form>
  );
}

// ── On a book's page ────────────────────────────────────────────────────────

const FORMAT_ICON: Record<ReadingSourceView["format"], string> = {
  ebook: "icon-[tabler--device-tablet]",
  comic: "icon-[tabler--book-2]",
  audio: "icon-[tabler--headphones]",
  pdf: "icon-[tabler--file-type-pdf]",
};

/** The book's copies on the household's servers as one row of "Open" buttons, and titles that might be this book
 * ("Is this it?"). "Not this book" waits behind "Wrong book?" — it's rarely needed, and one tap from Open otherwise. */
export function BookCopies({ itemId, itemName, householdId, canEdit }: { itemId: string; itemName: string; householdId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const key = ["reading-sources", householdId, itemId];
  const copies = useQuery({ queryKey: key, queryFn: () => api.itemReadingSources(itemId) });
  const servers = useQuery({ queryKey: ["reading-servers", householdId], queryFn: api.readingServers, staleTime: 60_000 });
  const [fixing, setFixing] = useState(false);
  const [finding, setFinding] = useState(false);
  const done = (data: Awaited<ReturnType<typeof api.itemReadingSources>>) => qc.setQueryData(key, data);
  const link = useMutation({ mutationFn: (sourceId: string) => api.linkReadingSource(itemId, sourceId), onSuccess: done });
  const refuse = useMutation({ mutationFn: (sourceId: string) => api.refuseReadingSource(itemId, sourceId), onSuccess: done });
  const c = copies.data;
  const hasServers = (servers.data?.data.length ?? 0) > 0;
  if (!c) return null;
  const find = canEdit && hasServers && (
    finding ? (
      <FindCopy itemId={itemId} itemName={itemName} householdId={householdId} onDone={() => setFinding(false)} />
    ) : (
      <button type="button" className="btn btn-text btn-sm self-start" onClick={() => setFinding(true)}>
        <span className="icon-[tabler--search] size-4" aria-hidden />
        <Trans>Find it on your book servers…</Trans>
      </button>
    )
  );
  if (!c.linked.length && !c.maybe.length) return find ? <div className="flex flex-col gap-2">{find}</div> : null;
  const error = link.error ?? refuse.error;
  const here = c.linked.filter((s) => !s.goneSince);
  const gone = c.linked.filter((s) => s.goneSince);
  return (
    <div className="flex flex-col gap-2">
      {c.linked.length > 0 && (
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-base-content/70">
            <Trans>On your book servers</Trans>
          </h3>
          {canEdit && (
            <button type="button" className="btn btn-text btn-xs tap" aria-pressed={fixing} onClick={() => setFixing(!fixing)}>
              {fixing ? <Trans>Done</Trans> : <Trans>Wrong book?</Trans>}
            </button>
          )}
        </div>
      )}
      {fixing ? (
        <ul className="divide-y divide-base-300">
          {c.linked.map((s) => (
            <li key={s.id} className="flex min-h-11 flex-wrap items-center gap-2 py-1 text-sm">
              <span className={`${FORMAT_ICON[s.format]} size-4 shrink-0 text-base-content/50`} aria-hidden />
              <span className="min-w-0 flex-1">
                {s.title}
                <span className="text-base-content/70"> · {t`${ph({ format: t(FORMAT[s.format]) })} on ${ph({ server: s.server })}`}</span>
              </span>
              <button type="button" className="btn btn-soft btn-error btn-sm" disabled={refuse.isPending} onClick={() => refuse.mutate(s.id)}>
                <Trans>Not this book</Trans>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        here.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {here.map((s) => (
              <li key={s.id}>
                {s.url ? (
                  <a className="btn btn-soft btn-sm" href={s.url} target="_blank" rel="noopener noreferrer" aria-label={t`Open the ${ph({ format: t(FORMAT[s.format]) })} in ${ph({ server: s.server })}`}>
                    <span className={`${FORMAT_ICON[s.format]} size-4`} aria-hidden />
                    {s.server}
                    <span className="icon-[tabler--external-link] size-3.5 opacity-60" aria-hidden />
                  </a>
                ) : (
                  <span className="btn btn-soft btn-sm pointer-events-none" aria-label={t`${ph({ format: t(FORMAT[s.format]) })} on ${ph({ server: s.server })}`}>
                    <span className={`${FORMAT_ICON[s.format]} size-4`} aria-hidden />
                    {s.server}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )
      )}
      {!fixing && gone.length > 0 && (
        <p className="text-sm text-base-content/70">{t`No longer on ${ph({ servers: [...new Set(gone.map((s) => s.server))].join(", ") })}`}</p>
      )}
      {c.maybe.length > 0 && (
        <ul className="flex flex-col gap-1">
          {c.maybe.map((s) => (
            <li key={s.id} className="flex min-h-11 flex-wrap items-center gap-2 rounded-field bg-base-200 px-3 py-1 text-sm">
              <span className="icon-[tabler--help-circle] size-4 shrink-0 text-base-content/50" aria-hidden />
              <span className="min-w-0 flex-1">
                {t`Is this it? ${ph({ title: s.title })}${ph({ by: s.authors.length ? ` — ${s.authors.join(", ")}` : "" })} (${ph({ format: t(FORMAT[s.format]) })} on ${ph({ server: s.server })})`}
              </span>
              {canEdit && (
                <span className="flex gap-1">
                  <button type="button" className="btn btn-text btn-sm" disabled={refuse.isPending} onClick={() => refuse.mutate(s.id)}>
                    <Trans>No</Trans>
                  </button>
                  <button type="button" className="btn btn-soft btn-primary btn-sm" disabled={link.isPending} onClick={() => link.mutate(s.id)}>
                    <Trans>It's this book</Trans>
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <div className="alert alert-soft alert-error text-sm">{error.message}</div>}
      {find}
    </div>
  );
}

/**
 * "Find it on your book servers…": search the household's catalogs for a title matching missed (another title, no ISBN)
 * and link it; "Look again now" reads every server's catalog straight away instead of at the next sync.
 */
function FindCopy({ itemId, itemName, householdId, onDone }: { itemId: string; itemName: string; householdId: string; onDone: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState(itemName);
  const [q, setQ] = useState(itemName);
  useEffect(() => {
    const id = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(id);
  }, [text]);
  const servers = useQuery({ queryKey: ["reading-servers", householdId], queryFn: api.readingServers, staleTime: 60_000 });
  const found = useQuery({ queryKey: ["reading-search", householdId, itemId, q], queryFn: () => api.searchReadingSources(q, itemId), enabled: q.length > 1 });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["reading-sources", householdId, itemId] });
    void qc.invalidateQueries({ queryKey: ["reading-search", householdId, itemId] });
  };
  const link = useMutation({
    mutationFn: (sourceId: string) => api.linkReadingSource(itemId, sourceId),
    onSuccess: (data) => {
      qc.setQueryData(["reading-sources", householdId, itemId], data);
      void qc.invalidateQueries({ queryKey: ["reading-search", householdId, itemId] });
    },
  });
  const lookAgain = useMutation({
    mutationFn: () => Promise.all((servers.data?.data ?? []).map((s) => api.syncReadingServer(s.id))),
    onSettled: () => {
      refresh();
      void qc.invalidateQueries({ queryKey: ["reading-servers", householdId] });
    },
  });
  const list = found.data?.data ?? [];
  const error = found.error ?? link.error ?? lookAgain.error;
  return (
    <div className="flex flex-col gap-2 rounded-box bg-base-200 p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">
          <Trans>Find it on your book servers</Trans>
        </h3>
        <button type="button" className="btn btn-text btn-xs tap" onClick={onDone}>
          <Trans>Done</Trans>
        </button>
      </div>
      <label className="input input-sm">
        <span className="icon-[tabler--search] size-4 text-base-content/50" aria-hidden />
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t`Title, author or ISBN`} aria-label={t`Search your book servers`} />
      </label>
      {q.length > 1 && found.isSuccess && !list.length && (
        <p className="text-sm text-base-content/70">
          <Trans>Nothing like that on your book servers yet.</Trans>
        </p>
      )}
      {list.length > 0 && (
        <ul className="divide-y divide-base-300">
          {list.map((s) => (
            <li key={s.id} className="flex min-h-11 flex-wrap items-center gap-2 py-1 text-sm">
              <span className={`${FORMAT_ICON[s.format]} size-4 shrink-0 text-base-content/50`} aria-hidden />
              <span className="min-w-0 flex-1">
                {s.title}
                {s.authors.length > 0 && <span className="text-base-content/70"> — {s.authors.join(", ")}</span>}
                <span className="block text-base-content/70">
                  {t`${ph({ format: t(FORMAT[s.format]) })} on ${ph({ server: s.server })}`}
                  {s.linkedTo && <> · {t`linked to ${ph({ thing: s.linkedTo.name })}`}</>}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-soft btn-primary btn-sm"
                disabled={link.isPending}
                aria-label={t`Link ${ph({ title: s.title })} on ${ph({ server: s.server })} to this book`}
                onClick={() => link.mutate(s.id)}
              >
                <Trans>It's this book</Trans>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm text-base-content/70">
        <span>
          <Trans>Just added it there?</Trans>
        </span>
        <button type="button" className="btn btn-text btn-sm" disabled={lookAgain.isPending} onClick={() => lookAgain.mutate()}>
          <span className={`icon-[tabler--refresh] size-4 ${lookAgain.isPending ? "animate-spin" : ""}`} aria-hidden />
          {lookAgain.isPending ? <Trans>Looking…</Trans> : <Trans>Look again now</Trans>}
        </button>
      </div>
      {error && <div className="alert alert-soft alert-error text-sm">{error.message}</div>}
    </div>
  );
}

// ── Scanning an ISBN ────────────────────────────────────────────────────────

function alreadyOn(s: ReadingSourceView) {
  const server = s.server;
  if (s.format === "audio") return t`Already on ${ph({ server })} as an audiobook`;
  if (s.format === "comic") return t`Already on ${ph({ server })} as a comic`;
  if (s.format === "pdf") return t`Already on ${ph({ server })} as a PDF`;
  return t`Already on ${ph({ server })} as an e-book`;
}

/** "Already on Calibre as an e-book": a scanned ISBN the household's servers have. */
export function AlreadyOnServers({ isbn }: { isbn: string }) {
  const titles = useQuery({ queryKey: ["reading-titles", isbn], queryFn: () => api.readingTitles(isbn), staleTime: 60_000, retry: false });
  const list = titles.data?.data ?? [];
  if (!list.length) return null;
  return (
    <ul className="flex flex-col gap-1 text-sm" role="status">
      {list.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center gap-2">
          <span className="icon-[tabler--books] size-4 text-primary" aria-hidden />
          <span className="min-w-0 flex-1">{alreadyOn(s)}</span>
          {s.url && (
            <a className="link link-primary tap" href={s.url} target="_blank" rel="noopener noreferrer">
              {t`Open in ${ph({ server: s.server })}`}
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
