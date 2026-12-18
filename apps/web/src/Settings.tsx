/**
 * Settings, in tabs (each its own #/settings… link): Household (members,
 * invitations), Plan & usage (PlanUsage.tsx), Notifications (calendar, push, other apps), Security (two-step
 * sign-in, sessions, recent sign-ins), Claude & API, and — for the server
 * admin only — Server (backups).
 *
 * Claude & API: keys let Claude (over MCP) and scripts use this
 * household's inventory; webhooks (Webhooks.tsx) tell other apps what happens in it. The key list is adapted from FlyonUI Pro "Dashboard
 * Modal 15" (member rows), the new-key dialog from "Dashboard Modal 14" and the
 * one-time reveal from "Dashboard Modal 7"; behaviour is plain React.
 */
import { ReadingServersCard } from "./ReadingServers";
import { navigateTo } from "./lib/navigate";
import { TopBar } from "./Nav";
import type { ApiKeySummary, NewApiKey, OAuthGrantSummary } from "@ferret/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { api } from "./lib/api";
import { API_HREF, type SettingsSection, settingsHref } from "./lib/route";
import { CopyField } from "./CopyField";
import { SigningKeyCard } from "./SigningKey";
import { DataExport } from "./DataExport";
import { DeleteHousehold } from "./DeleteForGood";
import { ShareLinks } from "./Shares";
import { Webhooks } from "./Webhooks";
import { PaperlessCard } from "./Paperless";
import { WeeklySummary } from "./PayOff";
import { Household } from "./Household";
import { Notifications } from "./Notifications";
import { Reminders } from "./Reminders";
import { Security } from "./Security";
import { Server } from "./Server";
import { Modal } from "./Modal";
import { HelpLink } from "./HelpLink";
import { TimeZoneCard } from "./TimeZone";
import { AmazonStoreCard, CurrencyCard } from "./Currency";
import { AiFillCard } from "./AiFill";
import { DoItForUsCard, TellMeCard } from "./Automations";
import { NotInPlan, PlanUsage, usePlanFeature } from "./PlanUsage";
import { inFerretApp } from "./lib/install";
import { useRole } from "./lib/auth";
import { t, ph, msg } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { MessageDescriptor } from "@lingui/core";

const TABS: { section: SettingsSection; label: MessageDescriptor; icon: string }[] = [
  { section: "household", label: msg`Household`, icon: "icon-[tabler--users]" },
  { section: "plan", label: msg`Usage`, icon: "icon-[tabler--gauge]" },
  { section: "notifications", label: msg`Notifications`, icon: "icon-[tabler--bell]" },
  { section: "security", label: msg`Security`, icon: "icon-[tabler--shield-lock]" },
  { section: "api", label: msg`Claude & API`, icon: "icon-[tabler--key]" },
  { section: "server", label: msg`Server`, icon: "icon-[tabler--server]" },
];

export function Settings(props: { section: SettingsSection; householdName: string; householdId: string }) {
  const { section, householdName, householdId } = props;
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const serverAdmin = me.data?.serverAdmin ?? false;
  const role = useRole(householdId);
  // Inside the phone app (its own sign-in, like a key): sign-in security and API keys need Ferret in a browser.
  const tabs = TABS.filter((tab) => (tab.section !== "server" || serverAdmin) && !(inFerretApp && (tab.section === "security" || tab.section === "api")));
  return (
    <div className="min-h-dvh bg-base-200">
      <header className="sticky top-0 z-10 border-b border-base-300 bg-base-100/85 backdrop-blur-md">
        <TopBar
          title={<Trans>Settings</Trans>}
          back="#/"
          sticky={false}
          actions={<span className="badge badge-soft badge-primary max-sm:hidden">{householdName}</span>}
        />
        <nav className="tabs tabs-bordered mx-auto max-w-4xl overflow-x-auto px-4 max-sm:px-1" aria-label={t`Settings sections`}>
          {tabs.map((tab) => (
            <a
              key={tab.section}
              href={settingsHref(tab.section)}
              // Tabs replace each other in history: Back leaves Settings, rather than stepping back through its tabs.
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                navigateTo(settingsHref(tab.section), { replace: true });
              }}
              className={`tab shrink-0 gap-2 max-sm:grow max-sm:px-2 max-sm:text-sm ${tab.section === section ? "tab-active" : ""}`}
              aria-current={tab.section === section ? "page" : undefined}
            >
              <span className={`${tab.icon} size-5 max-sm:hidden`} />
              {t(tab.label)}
            </a>
          ))}
        </nav>
      </header>

      <main className={`mx-auto flex ${section === "server" && serverAdmin ? "max-w-6xl" : "max-w-3xl"} flex-col gap-4 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]`}>
        {inFerretApp && (
          <div role="note" className="alert alert-soft alert-info items-start">
            <span className="icon-[tabler--info-circle] size-5 shrink-0" />
            <span>
              <Trans>
                In the app you can change what your sign-in there allows. Your password and security, API keys, Download
                everything, members and backups need Ferret in your browser.
              </Trans>
            </span>
          </div>
        )}
        {section === "household" && (
          <>
            <Household householdName={householdName} />
            <TimeZoneCard householdId={householdId} canManage={role === "owner" || role === "admin"} />
            <CurrencyCard householdId={householdId} canManage={role === "owner" || role === "admin"} />
            <AmazonStoreCard householdId={householdId} canManage={role === "owner" || role === "admin"} />
            <AiFillCard householdId={householdId} canManage={role === "owner" || role === "admin"} />
            <DoItForUsCard householdId={householdId} canManage={role === "owner" || role === "admin"} />
            <PaperlessCard householdId={householdId} canManage={role === "owner" || role === "admin"} />
            <ReadingServersCard householdId={householdId} canManage={role !== "viewer"} />
            <DataExport householdName={householdName} householdId={householdId} />
            <SigningKeyCard householdId={householdId} />
            <DeleteHousehold householdName={householdName} />
            <ShareLinks householdId={householdId} />
          </>
        )}
        {section === "plan" && <PlanUsage householdId={householdId} isOwner={role === "owner"} />}
        {section === "notifications" && (
          <>
            <Reminders householdId={householdId} />
            <TellMeCard householdId={householdId} />
            <WeeklySummary />
            <Notifications householdId={householdId} />
          </>
        )}
        {section === "security" && <Security />}
        {section === "server" &&
          (serverAdmin ? <Server /> : me.isSuccess && <div className="alert alert-soft alert-info"><Trans>Only the server admin sees this.</Trans></div>)}
        {section === "api" && (
          <>
            <ApiKeys householdName={householdName} householdId={householdId} />
            <ConnectClaude />
            <ConnectedApps householdName={householdName} householdId={householdId} />
            <Webhooks canManage={role === "owner" || role === "admin"} />
          </>
        )}
      </main>
    </div>
  );
}

function ApiKeys({ householdName, householdId }: { householdName: string; householdId: string }) {
  const qc = useQueryClient();
  const keysKey = ["api-keys", householdId];
  const keys = useQuery({ queryKey: keysKey, queryFn: api.listApiKeys });
  const refresh = () => qc.invalidateQueries({ queryKey: keysKey });
  const revoke = useMutation({ mutationFn: api.deleteApiKey, onSuccess: refresh });
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<NewApiKey | null>(null);
  const feature = usePlanFeature(householdId, "apiKeys");

  return (
    <>
      <section className="card" aria-labelledby="api-keys-title">
        <div className="card-body gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 id="api-keys-title" className="card-title flex items-center gap-2">
                <span className="icon-[tabler--key] size-5 text-primary" />
                <Trans>API keys</Trans>
                <HelpLink page="guide/claude.html" label={t`Claude and the API`} />
              </h2>
              <p className="text-sm text-base-content/70">
                <Trans>Let Claude (or your own scripts) look things up and keep {householdName}'s inventory up to date. A key only
                works for this household, and you can revoke it any time.</Trans>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={API_HREF} className="btn btn-soft btn-primary">
                <span className="icon-[tabler--book] size-5" />
                <Trans>API reference</Trans>
              </a>
              {feature.on && (
                <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
                  <span className="icon-[tabler--plus] size-5" />
                  <Trans>New key</Trans>
                </button>
              )}
            </div>
          </div>

          {!feature.on && <NotInPlan feature="apiKeys" planName={feature.planName} />}

          {keys.isPending && <span className="loading loading-spinner text-primary" />}
          {keys.isError && <div className="alert alert-soft alert-error">{keys.error.message}</div>}
          {revoke.isError && <div className="alert alert-soft alert-error">{revoke.error.message}</div>}
          {feature.on && keys.data && keys.data.data.length === 0 && (
            <div className="rounded-box border border-dashed border-base-content/20 p-6 text-center text-sm text-base-content/70">
              <Trans>No keys yet. Make one to connect Claude.</Trans>
            </div>
          )}
          {keys.data && keys.data.data.length > 0 && (
            <ul className="space-y-2 *:flex *:flex-wrap *:items-center *:gap-3 *:rounded-box *:p-2 *:hover:bg-neutral/10">
              {keys.data.data.map((key) => (
                <KeyRow key={key.id} apiKey={key} onRevoke={() => revoke.mutate(key.id)} busy={revoke.isPending} />
              ))}
            </ul>
          )}
        </div>
      </section>

      {creating && (
        <CreateKeyModal
          onClose={() => setCreating(false)}
          onCreated={(key) => {
            setCreating(false);
            setCreated(key);
            void refresh();
          }}
        />
      )}
      {created && <RevealKeyModal apiKey={created} onClose={() => setCreated(null)} />}
    </>
  );
}

function KeyRow({ apiKey, onRevoke, busy }: { apiKey: ApiKeySummary; onRevoke: () => void; busy: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const expired = apiKey.expiresAt && new Date(apiKey.expiresAt) < new Date();
  return (
    <li>
      <div className="avatar avatar-placeholder">
        <div className="size-10 rounded-full bg-primary/10 text-primary">
          <span className={`${apiKey.readOnly ? "icon-[tabler--eye]" : "icon-[tabler--key]"} size-5`} />
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="flex flex-wrap items-center gap-2 font-medium text-base-content">
          <span className="truncate">{apiKey.name ?? t`Unnamed key`}</span>
          {apiKey.readOnly && <span className="badge badge-soft badge-info badge-sm"><Trans>Read-only</Trans></span>}
          {apiKey.noDelete && <span className="badge badge-soft badge-info badge-sm"><Trans>No removing</Trans></span>}
          {expired && <span className="badge badge-soft badge-error badge-sm"><Trans>Expired</Trans></span>}
        </h3>
        <p className="flex flex-wrap gap-x-2 text-sm text-base-content/70">
          <code>{apiKey.start}…</code>
          <span><Trans>made {ph({ date: formatDate(apiKey.createdAt) })}</Trans></span>
          <span>{apiKey.lastUsedAt ? t`last used ${ph({ date: formatDate(apiKey.lastUsedAt) })}` : t`never used`}</span>
          {apiKey.expiresAt && !expired && <span><Trans>expires {ph({ date: formatDate(apiKey.expiresAt) })}</Trans></span>}
        </p>
      </div>
      {confirming ? (
        <div className="flex shrink-0 gap-1 max-sm:w-full max-sm:justify-end">
          <button type="button" className="btn btn-error btn-sm" onClick={onRevoke} disabled={busy}>
            <Trans>Revoke</Trans>
          </button>
          <button type="button" className="btn btn-text btn-sm" onClick={() => setConfirming(false)}>
            <Trans>Keep</Trans>
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn btn-text btn-sm btn-square btn-error shrink-0"
          aria-label={apiKey.name ? t`Revoke ${ph({ name: apiKey.name })}` : t`Revoke key`}
          onClick={() => setConfirming(true)}
        >
          <span className="icon-[tabler--trash] size-5" />
        </button>
      )}
    </li>
  );
}

/** How to use a key: the endpoint, and the one-liner for Claude Code. */
function ConnectClaude() {
  return (
    <section className="card" aria-labelledby="connect-title">
      <div className="card-body gap-3">
        <h2 id="connect-title" className="card-title flex items-center gap-2">
          <span className="icon-[tabler--plug-connected] size-5 text-primary" />
          <Trans>Connect Claude</Trans>
        </h2>
        <p className="text-sm text-base-content/70">
          <Trans>Ferret speaks MCP at the address below. Send the key as <code>Authorization: Bearer …</code></Trans>.
        </p>
        <CopyField label={t`MCP server URL`} value={mcpUrl()} icon="icon-[tabler--world]" />
        <p className="text-sm text-base-content/70">
          <Trans>In claude.ai (or another app that adds MCP servers by address), add it as a custom connector: it asks you to
          sign in to Ferret and pick a household — no key needed.</Trans>
        </p>
        <p className="text-sm text-base-content/70">
          <Trans>In Claude Code, run this once (with your key in place of <code>ferret_…</code></Trans>):
        </p>
        <CopyField label={t`Claude Code command`} value={claudeCommand("ferret_…")} icon="icon-[tabler--terminal-2]" />
      </div>
    </section>
  );
}

/** Apps that signed in with OAuth (claude.ai's connectors…) for this household with your account — Connect.tsx. */
function ConnectedApps({ householdName, householdId }: { householdName: string; householdId: string }) {
  const qc = useQueryClient();
  const grantsKey = ["oauth-grants", householdId];
  const grants = useQuery({ queryKey: grantsKey, queryFn: api.oauthGrants });
  const revoke = useMutation({ mutationFn: api.deleteOAuthGrant, onSuccess: () => qc.invalidateQueries({ queryKey: grantsKey }) });
  return (
    <section className="card" aria-labelledby="connected-apps-title">
      <div className="card-body gap-4">
        <div className="space-y-1">
          <h2 id="connected-apps-title" className="card-title flex items-center gap-2">
            <span className="icon-[tabler--apps] size-5 text-primary" />
            <Trans>Connected apps</Trans>
          </h2>
          <p className="text-sm text-base-content/70">
            <Trans>Apps you signed in to Ferret from, for {householdName}. Disconnecting one stops it at once.</Trans>
          </p>
        </div>
        {grants.isError && <div className="alert alert-soft alert-error">{grants.error.message}</div>}
        {revoke.isError && <div className="alert alert-soft alert-error">{revoke.error.message}</div>}
        {grants.isPending && <span className="loading loading-spinner text-primary" />}
        {grants.data && grants.data.data.length === 0 && (
          <div className="rounded-box border border-dashed border-base-content/20 p-6 text-center text-sm text-base-content/70">
            <Trans>No apps connected to {householdName}. An app you connect is listed under the household you picked for it.</Trans>
          </div>
        )}
        {grants.data && grants.data.data.length > 0 && (
          <ul className="space-y-2 *:flex *:flex-wrap *:items-center *:gap-3 *:rounded-box *:p-2 *:hover:bg-neutral/10">
            {grants.data.data.map((grant) => (
              <GrantRow key={grant.id} grant={grant} onRevoke={() => revoke.mutate(grant.id)} busy={revoke.isPending} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function GrantRow({ grant, onRevoke, busy }: { grant: OAuthGrantSummary; onRevoke: () => void; busy: boolean }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <li>
      <div className="avatar avatar-placeholder">
        <div className="size-10 rounded-full bg-primary/10 text-primary">
          <span className={`${grant.readOnly ? "icon-[tabler--eye]" : "icon-[tabler--plug-connected]"} size-5`} />
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="flex flex-wrap items-center gap-2 font-medium text-base-content">
          <span className="truncate">{grant.name}</span>
          {grant.readOnly && <span className="badge badge-soft badge-info badge-sm"><Trans>Read-only</Trans></span>}
          {grant.noDelete && <span className="badge badge-soft badge-info badge-sm"><Trans>No removing</Trans></span>}
        </h3>
        <p className="flex flex-wrap gap-x-2 text-sm text-base-content/70">
          {grant.redirectHost && <span>{grant.redirectHost}</span>}
          <span><Trans>connected {ph({ date: formatDate(grant.createdAt) })}</Trans></span>
          <span>{grant.lastUsedAt ? t`last used ${ph({ date: formatDate(grant.lastUsedAt) })}` : t`never used`}</span>
        </p>
      </div>
      {confirming ? (
        <div className="flex shrink-0 gap-1 max-sm:w-full max-sm:justify-end">
          <button type="button" className="btn btn-error btn-sm" onClick={onRevoke} disabled={busy}>
            <Trans>Disconnect</Trans>
          </button>
          <button type="button" className="btn btn-text btn-sm" onClick={() => setConfirming(false)}>
            <Trans>Keep</Trans>
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn btn-text btn-sm btn-square btn-error shrink-0"
          aria-label={t`Disconnect ${ph({ name: grant.name })}`}
          onClick={() => setConfirming(true)}
        >
          <span className="icon-[tabler--plug-connected-x] size-5" />
        </button>
      )}
    </li>
  );
}

const mcpUrl = () => `${window.location.origin}/mcp`;
const claudeCommand = (key: string) =>
  `claude mcp add --transport http ferret ${mcpUrl()} --header "Authorization: Bearer ${key}"`;

const EXPIRY_OPTIONS = [
  { label: msg`Never`, days: null },
  { label: msg`30 days`, days: 30 },
  { label: msg`90 days`, days: 90 },
  { label: msg`1 year`, days: 365 },
] as const;

const KEY_ACCESS = [
  { value: "full", label: msg`Everything`, detail: msg`Search, ask, add, change and remove things.` },
  { value: "change", label: msg`Add and change, no removing`, detail: msg`Can't delete things, mark them gone or merge them.` },
  { value: "read", label: msg`Read-only`, detail: msg`Can search and ask, but not add, change or remove anything.` },
] as const;

function CreateKeyModal({ onClose, onCreated }: { onClose: () => void; onCreated: (key: NewApiKey) => void }) {
  const create = useMutation({ mutationFn: api.createApiKey, onSuccess: onCreated });
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const days = String(form.get("expires"));
    const access = String(form.get("access"));
    create.mutate({
      name: String(form.get("name")).trim(),
      readOnly: access === "read",
      noDelete: access === "change",
      expiresInDays: days ? Number(days) : null,
    });
  }
  return (
    <Modal id="new-api-key" onClose={onClose}>
      <form className="flex flex-col gap-6" onSubmit={onSubmit}>
        <div className="space-y-1 text-center">
          <h3 id="new-api-key-title" className="text-2xl font-semibold text-base-content">
            <Trans>New API key</Trans>
          </h3>
          <p className="text-base-content/80"><Trans>For Claude, or a script of your own</Trans></p>
        </div>

        <div className="space-y-4">
          <div>
            <label className="label-text" htmlFor="key-name">
              <Trans>Name</Trans>
            </label>
            <div className="input">
              <span className="icon-[tabler--tag] my-auto me-3 size-5 shrink-0 text-base-content/80" />
              <input id="key-name" name="name" className="grow" placeholder={t`e.g. Claude Code on my Mac`} maxLength={60} required autoFocus />
            </div>
          </div>
          <div>
            <label className="label-text" htmlFor="key-expires">
              <Trans>Expires</Trans>
            </label>
            <select id="key-expires" name="expires" className="select" defaultValue="">
              {EXPIRY_OPTIONS.map((o) => (
                <option key={o.days ?? "never"} value={o.days ?? ""}>
                  {t(o.label)}
                </option>
              ))}
            </select>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="label-text mb-1"><Trans>What it can do</Trans></legend>
            {KEY_ACCESS.map((a) => (
              <label key={a.value} className="flex min-h-11 items-start gap-3 rounded-box border border-base-content/15 px-3 py-2 has-checked:border-primary">
                <input type="radio" name="access" value={a.value} className="radio radio-primary mt-0.5" defaultChecked={a.value === "full"} />
                <span>
                  <span className="label-text block text-base">{t(a.label)}</span>
                  <span className="text-sm text-base-content/70">{t(a.detail)}</span>
                </span>
              </label>
            ))}
          </fieldset>
        </div>

        {create.isError && <div className="alert alert-soft alert-error">{create.error.message}</div>}

        <div className="flex flex-wrap items-center justify-end gap-4">
          <button type="button" className="btn btn-secondary btn-soft" onClick={onClose}>
            <Trans>Cancel</Trans>
          </button>
          <button type="submit" className="btn btn-primary" disabled={create.isPending}>
            {create.isPending && <span className="loading loading-spinner loading-sm" />}
            <Trans>Create key</Trans>
          </button>
        </div>
      </form>
    </Modal>
  );
}

function RevealKeyModal({ apiKey, onClose }: { apiKey: NewApiKey; onClose: () => void }) {
  return (
    <Modal id="api-key-created" onClose={onClose}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col items-center text-center">
          <div className="avatar avatar-placeholder mb-4">
            <div className="size-16 rounded-xl border border-success/30 text-success">
              <span className="icon-[tabler--key] size-8" />
            </div>
          </div>
          <h3 id="api-key-created-title" className="text-2xl font-semibold text-base-content">
            <Trans>{ph({ name: apiKey.name ?? "" })} is ready</Trans>
          </h3>
          <p className="text-base-content/80"><Trans>Copy it now. Ferret only keeps a fingerprint, so it can't show it to you again.</Trans></p>
        </div>
        <CopyField label={t`API key`} value={apiKey.key} icon="icon-[tabler--key]" />
        <div className="space-y-2">
          <p className="text-sm text-base-content/70"><Trans>Connect Claude Code with it:</Trans></p>
          <CopyField label={t`Claude Code command`} value={claudeCommand(apiKey.key)} icon="icon-[tabler--terminal-2]" />
        </div>
        <hr className="-mx-6 border-base-content/20 sm:-mx-10" />
        <div className="flex justify-end">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            <Trans>Done</Trans>
          </button>
        </div>
      </div>
    </Modal>
  );
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
