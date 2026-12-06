/**
 * The first-time checklist on Home: a home, its rooms, categories, the first things, the family — and the steps of
 * whatever the person said they want Ferret for first (insurance, boxes, upkeep, a collection), in the order chosen.
 * Each step is ticked from what's really there (not from clicks), and it goes away once done — or when hidden.
 */
import type { Overview, SetupGoal, SetupProgress } from "@ferret/shared";
import { SETUP_GOALS } from "@ferret/shared/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCategories } from "./Catalog";
import { api } from "./lib/api";
import { authClient, useCanEdit } from "./lib/auth";
import {
  CATEGORIES_HREF,
  COLLECTIONS_HREF,
  COVERAGE_HREF,
  IMPORT_HREF,
  LABELS_HREF,
  MAINTENANCE_HREF,
  PLACES_HREF,
  REPORT_HREF,
  SETTINGS_HREF,
  WALKTHROUGH_HREF,
  missingHref,
  settingsHref,
} from "./lib/route";
import { t, ph } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";

/** Hidden on this device before hiding was kept with the account. */
const legacyHidden = (householdId: string) => {
  try {
    return localStorage.getItem(`ferret-setup-hidden-${householdId}`) === "1";
  } catch {
    return false;
  }
};

type Step = { key: string; label: string; detail: string; done: boolean; href: string; action: string; more?: { href: string; action: string } };

const GOAL_NAMES = (): Record<SetupGoal, { label: string; icon: string }> => ({
  insurance: { label: t`A record for insurance`, icon: "icon-[tabler--shield-check]" },
  boxes: { label: t`Boxes and storage`, icon: "icon-[tabler--box]" },
  upkeep: { label: t`Looking after the house`, icon: "icon-[tabler--tool]" },
  collection: { label: t`A collection`, icon: "icon-[tabler--cards]" },
});

/** "Most of them": all of a few things, or this many once there are more. */
const most = (have: number, of: number, enough: number) => of > 0 && have >= Math.min(of, enough);

function goalSteps(goal: SetupGoal, c: SetupProgress["counts"]): Step[] {
  switch (goal) {
    case "insurance":
      return [
        { key: "valued", label: t`Put a value on your things`, detail: t`What you paid, or what it would cost today — the report adds it up.`, done: most(c.valued, c.owned, 10), href: missingHref("value"), action: t`Without a value` },
        { key: "receipts", label: t`Keep receipts with them`, detail: t`A photo of the receipt or manual on each thing worth claiming.`, done: most(c.withDocument, c.owned, 5), href: missingHref("document"), action: t`Without a receipt` },
        {
          key: "coverage",
          label: t`Add your policy's limits`,
          detail: t`Jewelry, electronics, the total — Ferret shows where you're over.`,
          done: c.coverageLimits > 0,
          href: COVERAGE_HREF,
          action: t`Coverage`,
          more: { href: REPORT_HREF, action: t`Insurance report` },
        },
      ];
    case "boxes":
      return [
        { key: "labels", label: t`Print QR labels`, detail: t`Blank ones to stick on boxes as you pack, or one for each shelf.`, done: c.labels > 0, href: LABELS_HREF, action: t`Labels` },
        { key: "boxes", label: t`Make your first box`, detail: t`Scan a blank label, choose A new box, and say which room it's in.`, done: c.boxes > 0, href: PLACES_HREF, action: t`Places` },
        { key: "packed", label: t`Say what's in your boxes`, detail: t`Open the box and add what's in it, or scan each thing in with Move things here.`, done: c.packed >= 5, href: PLACES_HREF, action: t`Places` },
      ];
    case "upkeep":
      return [
        { key: "appliances", label: t`Add your appliances`, detail: t`Add each one — then Read a label in its Edit, with a photo of the rating plate, fills in the model and serial.`, done: c.withModel >= 3, href: WALKTHROUGH_HREF, action: t`Walk through` },
        { key: "tasks", label: t`Add common house tasks`, detail: t`Furnace filters, smoke alarms, the gutters — pick the ones your house needs.`, done: c.tasks > 0, href: MAINTENANCE_HREF, action: t`Maintenance` },
        { key: "reminders", label: t`Turn on reminders`, detail: t`Notifications on this device, or the tasks in your calendar.`, done: c.reminders > 0, href: settingsHref("notifications"), action: t`Reminders` },
      ];
    case "collection":
      return [
        { key: "collection", label: t`Start a collection`, detail: t`Coins, cards, records, LEGO — with the fields that kind of thing needs.`, done: c.collections > 0, href: COLLECTIONS_HREF, action: t`Collections` },
        { key: "collected", label: t`Add to it`, detail: t`Scan barcodes, cards or covers into it, and keep a want list.`, done: c.inCollections >= 5, href: COLLECTIONS_HREF, action: t`Collections` },
      ];
  }
}

export function SetupChecklist({ householdId, o }: { householdId: string; o: Overview }) {
  const categories = useCategories(householdId);
  const org = authClient.useActiveOrganization();
  const canEdit = useCanEdit(householdId);
  const qc = useQueryClient();
  const setup = useQuery({ queryKey: ["setup", householdId], queryFn: api.setup, enabled: canEdit });
  const save = useMutation({
    mutationFn: api.setSetup,
    onSuccess: (data) => qc.setQueryData(["setup", householdId], data),
  });
  const goals = setup.data?.goals ?? [];
  const counts = setup.data?.counts;
  const steps: Step[] = [
    { key: "home", label: t`Add your home`, detail: t`A property — or several: a cabin, a storage unit.`, done: o.properties > 0, href: PLACES_HREF, action: t`Places` },
    { key: "rooms", label: t`Add its rooms`, detail: t`Kitchen, garage, shelves and closets inside them.`, done: o.locations > 0, href: PLACES_HREF, action: t`Places` },
    {
      key: "categories",
      label: t`Choose categories`,
      detail: t`Start from the suggested ones and change them later.`,
      done: (categories.data?.length ?? 0) > 0,
      href: CATEGORIES_HREF,
      action: t`Categories`,
    },
    {
      key: "things",
      label: t`Add your first things`,
      detail: t`Walk through a room with your camera, or import a spreadsheet.`,
      done: o.total.items > 0,
      href: WALKTHROUGH_HREF,
      action: t`Walk through`,
      more: { href: IMPORT_HREF, action: t`Import` },
    },
    ...(counts ? goals.flatMap((g) => goalSteps(g, counts)) : []),
    {
      key: "invite",
      label: t`Invite your household`,
      detail: t`So everyone can find things — viewers can only look.`,
      done: (org.data?.members.length ?? 0) > 1,
      href: SETTINGS_HREF,
      action: t`Invite`,
    },
  ];
  const left = steps.filter((s) => !s.done).length;
  const hidden = setup.data?.hidden || legacyHidden(householdId);
  // A household well under way doesn't need it, unless its person chose what they want Ferret for; nor one that's done or said so.
  if (!canEdit || !setup.data || hidden || left === 0 || (o.total.items >= 25 && goals.length === 0) || !categories.data || !org.data) return null;
  const next = steps.findIndex((s) => !s.done);
  const names = GOAL_NAMES();
  const toggle = (g: SetupGoal) => save.mutate({ goals: goals.includes(g) ? goals.filter((x) => x !== g) : [...goals, g] });
  return (
    <section className="card" aria-labelledby="setup-title">
      <div className="card-body gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="icon-[tabler--rocket] size-6 text-primary" />
          <div className="min-w-0 flex-1">
            <h2 id="setup-title" className="text-lg font-semibold text-base-content">
              <Trans>Getting started</Trans>
            </h2>
            <p className="text-sm text-base-content/70">
              <Trans>{ph({ done: steps.length - left })} of {ph({ total: steps.length })} done</Trans>
            </p>
          </div>
          <button
            type="button"
            className="btn btn-text btn-sm"
            disabled={save.isPending}
            onClick={() => save.mutate({ hidden: true })}
          >
            <Trans>Hide</Trans>
          </button>
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-sm text-base-content/70" id="setup-goals">
            <Trans>
              What do you want Ferret for first? Pick any, and their steps join the list.{" "}
              <a href="/docs/guide/uses.html" className="link tap">
                What people use Ferret for
              </a>
            </Trans>
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby="setup-goals">
            {SETUP_GOALS.map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={goals.includes(g)}
                disabled={save.isPending}
                onClick={() => toggle(g)}
                className={`btn btn-sm min-h-11 ${goals.includes(g) ? "btn-primary" : "btn-outline btn-secondary"}`}
              >
                <span className={`${names[g].icon} size-4`} />
                {names[g].label}
              </button>
            ))}
          </div>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-base-content/10" aria-hidden>
          <div className="h-full rounded-full bg-primary" style={{ width: `${((steps.length - left) / steps.length) * 100}%` }} />
        </div>
        <ol className="flex flex-col divide-y divide-base-content/10">
          {steps.map((s, i) => (
            <li key={s.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <span
                className={`flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                  s.done ? "bg-success text-success-content" : i === next ? "border-2 border-primary text-primary" : "border border-base-content/25 text-base-content/70"
                }`}
              >
                {s.done ? <span className="icon-[tabler--check] size-4" /> : i + 1}
                <span className="sr-only">{s.done ? t` (done)` : ""}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block font-medium ${s.done ? "text-base-content/70 line-through" : "text-base-content"}`}>{s.label}</span>
                {!s.done && <span className="block text-sm text-base-content/70">{s.detail}</span>}
              </span>
              {!s.done && (
                <span className={`flex flex-wrap gap-2 ${s.more ? "basis-full ps-10 sm:basis-auto sm:ps-0" : "justify-end"}`}>
                  <a href={s.href} className={`btn btn-sm ${i === next ? "btn-primary" : "btn-soft btn-primary"}`}>
                    {s.action}
                  </a>
                  {s.more && (
                    <a href={s.more.href} className="btn btn-soft btn-primary btn-sm">
                      {s.more.action}
                    </a>
                  )}
                </span>
              )}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
