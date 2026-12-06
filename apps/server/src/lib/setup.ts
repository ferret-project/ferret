/**
 * Getting started on Home (person_setting.setup): the goals a person chose — insurance, boxes, upkeep, a collection —
 * whether they hid it, and the counts its steps are ticked from. Each step is ticked from what's really there, never
 * from clicks. Theirs alone, per household, like the dashboard's layout.
 */
import { SETUP_GOALS, type SetupGoal, type SetupInput, type SetupProgress } from "@ferret/shared";
import { and, count, eq, isNotNull, isNull, type SQL } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { calendarFeed, collection, coverageLimit, item, label, maintenanceTask, notificationChannel, personSetting, pushSubscription } from "../db/schema";
import { type Caller, itemScope } from "./inventory";

type Saved = { goals: SetupGoal[]; hidden: boolean };

async function saved(v: Caller): Promise<Saved> {
  const [row] = await v.db
    .select({ setup: personSetting.setup })
    .from(personSetting)
    .where(and(eq(personSetting.householdId, v.householdId), eq(personSetting.userId, v.userId)));
  const known = new Set<string>(SETUP_GOALS);
  return { goals: [...new Set(row?.setup?.goals ?? [])].filter((g) => known.has(g)), hidden: row?.setup?.hidden ?? false };
}

async function counted(v: Caller, table: SQLiteTable, where: SQL | undefined) {
  return (await v.db.select({ n: count() }).from(table).where(where))[0]?.n ?? 0;
}

export async function getSetup(v: Caller): Promise<SetupProgress> {
  const things = (more?: SQL) => counted(v, item, more ? and(itemScope(v, { owned: true }), more) : itemScope(v, { owned: true }));
  const [setup, owned, noValue, noDocument, coverageLimits, boxes, packed, labels, withModel, tasks, push, calendar, channels, collections, inCollections] =
    await Promise.all([
      saved(v),
      things(),
      counted(v, item, itemScope(v, { missing: "value", owned: true })),
      counted(v, item, itemScope(v, { missing: "document", owned: true })),
      counted(v, coverageLimit, eq(coverageLimit.householdId, v.householdId)),
      counted(v, item, itemScope(v, { boxes: true })),
      things(isNotNull(item.containerItemId)),
      counted(v, label, eq(label.householdId, v.householdId)),
      things(isNotNull(item.model)),
      counted(v, maintenanceTask, and(eq(maintenanceTask.householdId, v.householdId), isNull(maintenanceTask.deletedAt))),
      counted(v, pushSubscription, and(eq(pushSubscription.householdId, v.householdId), eq(pushSubscription.userId, v.userId))),
      counted(v, calendarFeed, and(eq(calendarFeed.householdId, v.householdId), eq(calendarFeed.userId, v.userId))),
      counted(v, notificationChannel, and(eq(notificationChannel.householdId, v.householdId), eq(notificationChannel.userId, v.userId))),
      counted(v, collection, and(eq(collection.householdId, v.householdId), isNull(collection.deletedAt))),
      things(isNotNull(item.collectionId)),
    ]);
  return {
    ...setup,
    counts: {
      owned,
      valued: owned - noValue,
      withDocument: owned - noDocument,
      coverageLimits,
      boxes,
      packed,
      labels,
      withModel,
      tasks,
      reminders: push + calendar + channels,
      collections,
      inCollections,
    },
  };
}

/** Saves what's sent (the goals in the order chosen, or hidden), and answers with the whole of it. */
export async function setSetup(v: Caller, input: SetupInput): Promise<SetupProgress> {
  const before = await saved(v);
  const setup: Saved = { goals: input.goals ? [...new Set(input.goals)] : before.goals, hidden: input.hidden ?? before.hidden };
  await v.db
    .insert(personSetting)
    .values({ householdId: v.householdId, userId: v.userId, setup })
    .onConflictDoUpdate({ target: [personSetting.householdId, personSetting.userId], set: { setup } });
  return getSetup(v);
}
