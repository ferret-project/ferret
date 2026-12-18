/**
 * Small automation inside Ferret (server: lib/automations.ts, lib/alerts.ts):
 * - DoItForUsCard (Settings → Household): what Ferret does by itself after a change — each off until an owner or admin
 *   switches it on.
 * - TellMeCard (Settings → Notifications): each person's "tell me right away" — events as they happen, by push and
 *   their own apps, maybe only one place's or tag's. Never about what they did themselves.
 * Anything bigger (another app reacting to Ferret) is webhooks (Webhooks.tsx) — the help's Automating Ferret.
 */
import type { AlertEvent, HouseholdAutomations } from "@ferret/shared";
import type { MessageDescriptor } from "@lingui/core";
import { msg, plural, t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTags } from "./Catalog";
import { PlacePicker } from "./Combobox";
import { HelpLink } from "./HelpLink";
import { api } from "./lib/api";

const SWITCHES: { key: Exclude<keyof HouseholdAutomations, "lendWeeks">; label: MessageDescriptor; hint: MessageDescriptor }[] = [
  {
    key: "moveIsSeen",
    label: msg`Moving a thing counts as seeing it`,
    hint: msg`When someone moves a thing to another place or box, "Last seen" becomes that moment. Things carried along inside a box don't count.`,
  },
  {
    key: "goneEndsOpen",
    label: msg`Gone things let go of what's open`,
    hint: msg`Marking a thing sold, given away or lost ends its loan and takes it out of its kits.`,
  },
  {
    key: "restockIsPurchase",
    label: msg`Restocking is buying`,
    hint: msg`Restocking something with a "keep at least" that was on the shopping list sets its purchase date to that day — for filters and batteries, not a set of chairs.`,
  },
];

/** Settings → Household: "Do it for us". */
export function DoItForUsCard({ householdId, canManage }: { householdId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ["household-settings", householdId], queryFn: api.householdSettings });
  const save = useMutation({
    mutationFn: (automations: Partial<HouseholdAutomations>) => api.setHouseholdSettings({ automations }),
    onSuccess: (data) => qc.setQueryData(["household-settings", householdId], data),
  });
  const a = settings.data?.automations;
  if (!a) return null;
  const busy = !canManage || save.isPending;
  return (
    <section className="card" aria-labelledby="do-it-title">
      <div className="card-body gap-3">
        <h2 id="do-it-title" className="card-title flex items-center gap-2">
          <span className="icon-[tabler--wand] size-5 text-primary" />
          <Trans>Do it for us</Trans>
          <HelpLink page="guide/automating.html#do-it-for-us" label={t`Do it for us`} />
        </h2>
        <p className="text-sm text-base-content/70">
          <Trans>Small things Ferret can do by itself after a change. Each is written into the thing's history, like a change you made.</Trans>
        </p>
        <ul className="flex flex-col gap-3">
          {SWITCHES.map((s) => (
            <li key={s.key}>
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" className="switch switch-primary mt-0.5" checked={a[s.key]} disabled={busy} onChange={(e) => save.mutate({ [s.key]: e.target.checked })} />
                <span className="min-w-0">
                  <span className="block font-medium">{t(s.label)}</span>
                  <span className="block text-sm text-base-content/70">{t(s.hint)}</span>
                </span>
              </label>
            </li>
          ))}
          <li className="flex flex-col gap-2">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="switch switch-primary mt-0.5"
                checked={a.lendWeeks !== null}
                disabled={busy}
                onChange={(e) => save.mutate({ lendWeeks: e.target.checked ? 2 : null })}
              />
              <span className="min-w-0">
                <span className="block font-medium">
                  <Trans>Lent things are due back</Trans>
                </span>
                <span className="block text-sm text-base-content/70">
                  <Trans>Lending something without a due date gives it one, so you and the borrower get reminded. You can still clear it.</Trans>
                </span>
              </span>
            </label>
            {a.lendWeeks !== null && (
              <div className="ms-14 flex flex-wrap items-center gap-2">
                <label htmlFor="lend-weeks" className="text-sm">
                  <Trans>Due back after</Trans>
                </label>
                <select id="lend-weeks" className="select w-36" value={a.lendWeeks} disabled={busy} onChange={(e) => save.mutate({ lendWeeks: Number(e.target.value) })}>
                  {[1, 2, 3, 4, 6, 8, 12].map((w) => (
                    <option key={w} value={w}>
                      {plural(w, { one: "# week", other: "# weeks" })}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </li>
        </ul>
        {!canManage && (
          <p className="text-sm text-base-content/70">
            <Trans>The household's owner and admins change these.</Trans>
          </p>
        )}
        {save.isError && <div className="alert alert-soft alert-error text-sm">{save.error.message}</div>}
      </div>
    </section>
  );
}

const ALERTS: { event: AlertEvent; label: MessageDescriptor }[] = [
  { event: "stock.low", label: msg`Something runs low or out` },
  { event: "stock.restocked", label: msg`Something is restocked` },
  { event: "recall.found", label: msg`A recall may match one of our things` },
  { event: "item.created", label: msg`Someone adds a thing` },
  { event: "item.moved", label: msg`Someone moves a thing` },
  { event: "item.gone", label: msg`Someone marks a thing sold, given away or lost` },
  { event: "loan.started", label: msg`Someone lends or borrows something` },
  { event: "loan.returned", label: msg`Something lent or borrowed is back` },
  { event: "task.done", label: msg`Someone marks maintenance done` },
  { event: "kit.packed", label: msg`Someone packs a kit` },
  { event: "kit.unpacked", label: msg`Someone unpacks a kit` },
];

/** Settings → Notifications: "Tell me right away" — this person's own. */
export function TellMeCard({ householdId }: { householdId: string }) {
  const qc = useQueryClient();
  const key = ["alerts", householdId];
  const setting = useQuery({ queryKey: key, queryFn: api.alerts });
  const tags = useTags(householdId);
  const save = useMutation({ mutationFn: api.setAlerts, onSuccess: (data) => qc.setQueryData(key, data) });
  const s = setting.data;
  if (!s) return null;
  const change = (patch: Partial<{ events: AlertEvent[]; locationId: string | null; tagId: string | null }>) =>
    save.mutate({ events: s.events, locationId: s.locationId, tagId: s.tagId, ...patch });
  const toggle = (event: AlertEvent, on: boolean) => change({ events: on ? [...s.events, event] : s.events.filter((e) => e !== event) });
  return (
    <section className="card" aria-labelledby="tell-me-title">
      <div className="card-body gap-3">
        <h2 id="tell-me-title" className="card-title flex items-center gap-2">
          <span className="icon-[tabler--bolt] size-5 text-primary" />
          <Trans>Tell me right away</Trans>
          <HelpLink page="guide/reminders.html#tell-me-right-away" label={t`Tell me right away`} />
        </h2>
        <p className="text-sm text-base-content/70">
          <Trans>Hear about what others in the household do as it happens — never what you did yourself. It comes where your reminders do. Just for you.</Trans>
        </p>
        {s.events.length > 0 && s.devices + s.channels === 0 && (
          <div role="note" className="alert alert-soft alert-warning items-start gap-2 text-sm">
            <span className="icon-[tabler--alert-triangle] size-5 shrink-0" />
            <span>
              <Trans>Nothing will arrive yet: turn on push on this device under Reminders, or add another app below.</Trans>
            </span>
          </div>
        )}
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">
            <Trans>What to tell you about</Trans>
          </legend>
          {ALERTS.map((a) => (
            <label key={a.event} className="flex min-h-11 cursor-pointer items-center gap-3">
              <input type="checkbox" className="checkbox checkbox-primary" checked={s.events.includes(a.event)} disabled={save.isPending} onChange={(e) => toggle(a.event, e.target.checked)} />
              <span>{t(a.label)}</span>
            </label>
          ))}
        </fieldset>
        {s.events.length > 0 && (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">
              <Trans>Only about things…</Trans>
            </p>
            <PlacePicker
              householdId={householdId}
              id="alerts-place"
              name="locationId"
              label={t`In this place (and inside it)`}
              noneLabel={t`Anywhere`}
              value={s.locationId}
              onChange={(locationId) => change({ locationId })}
            />
            <div className="flex flex-col gap-1">
              <label className="label-text" htmlFor="alerts-tag">
                <Trans>With this tag</Trans>
              </label>
              <select id="alerts-tag" className="select" value={s.tagId ?? ""} disabled={save.isPending || !tags.data?.length} onChange={(e) => change({ tagId: e.target.value || null })}>
                <option value="">{t`Any tag`}</option>
                {(tags.data ?? []).map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
        {save.isError && <div className="alert alert-soft alert-error text-sm">{save.error.message}</div>}
      </div>
    </section>
  );
}
