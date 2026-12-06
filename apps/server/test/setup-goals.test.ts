/** Getting started (lib/setup.ts): each person's goals and hiding, and the counts its steps are ticked from. */
import type { SetupProgress } from "@ferret/shared";
import { describe, expect, it } from "vitest";
import { member } from "../src/db/schema";
import { setup } from "./helpers";

const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;

describe("Getting started", () => {
  it("keeps each person's goals in the order chosen, and hiding, apart from everyone else's", async () => {
    const { db, user } = await setup();
    const ann = await user("ann");
    const bob = await user("bob");
    const bobId = (await db.query.user.findFirst({ where: (u, { eq }) => eq(u.name, "bob") }))!.id;
    await db.insert(member).values({ id: crypto.randomUUID(), organizationId: ann.householdId, userId: bobId, role: "viewer", createdAt: new Date() });
    const put = (u: typeof ann, body: unknown, household?: string) =>
      u.as("/api/v1/setup", { method: "PUT", body: JSON.stringify(body), headers: household ? { "X-Household-Id": household } : {} });

    const first = await json<SetupProgress>(ann.as("/api/v1/setup"));
    expect(first.goals).toEqual([]);
    expect(first.hidden).toBe(false);

    const chosen = await json<SetupProgress>(put(ann, { goals: ["boxes", "insurance", "boxes"] }));
    expect(chosen.goals).toEqual(["boxes", "insurance"]);
    // Hiding leaves the goals alone; an unknown goal is refused.
    expect((await json<SetupProgress>(put(ann, { hidden: true }))).goals).toEqual(["boxes", "insurance"]);
    expect((await put(ann, { goals: ["gardening"] })).status).toBe(422);

    // A viewer may choose their own; it's theirs alone.
    expect((await put(bob, { goals: ["collection"] }, ann.householdId)).status).toBe(200);
    expect((await json<SetupProgress>(ann.as("/api/v1/setup"))).goals).toEqual(["boxes", "insurance"]);
    expect((await json<SetupProgress>(bob.as("/api/v1/setup", { headers: { "X-Household-Id": ann.householdId } }))).hidden).toBe(false);
  });

  it("counts what's really there", async () => {
    const { user } = await setup();
    const ann = await user("ann");
    const box = await ann.addItem({ name: "Box 1", isContainer: true });
    await ann.addItem({ name: "Tent", containerItemId: box.id, valueCents: 20_000 });
    await ann.addItem({ name: "Dishwasher", model: "SHX878", purchasePriceCents: 90_000 });
    await ann.addItem({ name: "Old lamp", disposition: "given" });
    await ann.as("/api/v1/maintenance", { method: "POST", body: JSON.stringify({ title: "Change the furnace filter", intervalDays: 90 }) });

    const { counts } = await json<SetupProgress>(ann.as("/api/v1/setup"));
    expect(counts).toMatchObject({ owned: 3, valued: 2, boxes: 1, packed: 1, withModel: 1, tasks: 1, labels: 0, collections: 0, reminders: 0 });
  });
});
