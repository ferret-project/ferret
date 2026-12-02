/**
 * Ready-made prompts any MCP client can offer (Claude shows them in its "+" menu): each is a short plan of which of
 * Ferret's tools to call for a job that takes several — getting a room ready for an insurance claim, getting ready for
 * a season, planning a move, packing for a trip. No AI runs on the server for them: the client's model follows the
 * plan with the tools. They look first and change things only as the person says yes, and only as far as the key may
 * (read-only: look and report; no removing: never mark gone).
 */
import { completable, type McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import * as svc from "../lib/inventory";
import { todayFor } from "../lib/household-time";
import * as kits from "../lib/kits";
import type { McpCaller } from "./server";

const SEASONS = ["winter", "spring", "summer", "fall"] as const;

/** Up to 20 of `names` that start with (else contain) what's been typed, case ignored. */
function suggest(names: Iterable<string>, typed: string | undefined) {
  const q = (typed ?? "").trim().toLowerCase();
  const all = [...new Set(names)];
  const starts = all.filter((n) => n.toLowerCase().startsWith(q));
  const inside = all.filter((n) => !starts.includes(n) && n.toLowerCase().includes(q));
  return [...starts, ...inside].slice(0, 20);
}

/** What this caller may do, said once at the end of each plan. */
function limits(v: McpCaller) {
  if (v.readOnly) {
    return "This connection can only look things up: don't try to change anything. Where the plan says to fill something in or change it, list it for the person to do in Ferret instead.";
  }
  const base = "Change things only after the person says yes, and never make up values (prices, serial numbers, dates): ask, or leave it empty.";
  return v.noDelete ? `${base} This connection can't remove things or mark them gone: where that's wanted, say so and leave it for the person to do in Ferret.` : base;
}

const say = (text: string) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text } }] });

export function registerPrompts(server: McpServer, v: McpCaller) {
  const placeNames = async (typed: string | undefined) => {
    const { properties } = await svc.locationTree(v);
    const paths = await svc.locationPaths(v);
    return suggest([...properties.map((p) => p.name), ...paths.values()], typed);
  };
  const kitNames = async (typed: string | undefined) => suggest((await kits.listKits(v)).map((k) => k.name), typed);

  server.registerPrompt(
    "insurance_prep",
    {
      title: "Get a room ready for an insurance claim",
      description: "Goes through a room (or the whole home) for what an insurer would ask: values, receipts, serial numbers and photos, and whether the insurance limits cover it.",
      argsSchema: z.object({
        place: completable(z.string(), placeNames).optional().describe("A room or property, e.g. Living room; leave out for everywhere"),
      }),
    },
    ({ place }) =>
      say(
        `Help me get ${place ? `"${place}"` : "our home"} ready in case we ever need to make an insurance claim, using Ferret.

1. ${place ? `Find "${place}" with list_locations (a property or a room; ask me if more than one matches), then list_items with its locationId — every page.` : "Call inventory_report for totals by property and room, then list_items room by room, starting with the most valuable rooms."}
2. For each thing, note what's missing for a claim: no value or purchase price, no serial number on electronics, appliances, tools and bikes, no receipt or no photo (get_item shows its photos and documents). Valuable things first.
3. Call coverage_check: say which limits fall short, and by how much, for what's in ${place ? "this room" : "the home"}.
4. Give me a short summary: what's covered well, the gaps (most valuable first), and the ten things worth fixing first.
5. Then offer to go through the gaps with me one at a time: I tell you the price, serial number or where the receipt is, and you add it with update_item; for a photo, I can send it and you add it with add_photo.

${limits(v)}`,
      ),
  );

  server.registerPrompt(
    "season_prep",
    {
      title: "Get ready for the season",
      description: "Maintenance due before the season, supplies running low, and the seasonal things to get out, check or put away.",
      argsSchema: z.object({
        season: completable(z.string(), (typed) => suggest(SEASONS, typed))
          .optional()
          .describe("winter, spring, summer or fall; leave out for the one coming up"),
      }),
    },
    ({ season }) =>
      say(
        `Help me get the house ready for ${season?.trim() || "the coming season"}, using Ferret. Today is ${todayFor(v)}.

1. Call list_maintenance with status "overdue", then "due" and "upcoming": pick out what's overdue or due over the next two months, and the seasonal jobs (furnace or AC service, filters, gutters, winterizing or de-winterizing pipes, sprinklers, the chimney, smoke alarm batteries). Say which items they're for and who usually does them.
2. Call shopping_list for supplies running low, and say which of them the jobs above need (filters, salt, batteries…).
3. Use search_inventory to find the seasonal things themselves (for winter: snow blower, shovels, ice melt, heaters, winter tires; for summer: AC units, fans, mower, hoses, pool and patio things) — where they're kept, and when each was last seen or serviced.
4. Call what_needs_attention for anything else urgent (recalls, warranties ending).
5. Give me one checklist, in the order I should do it, with the dates.
6. As I do things, record them: complete_maintenance for a job done, adjust_stock for supplies used or bought, and save_maintenance for a job I want to start tracking.

${limits(v)}`,
      ),
  );

  server.registerPrompt(
    "plan_a_move",
    {
      title: "Plan a move",
      description: "Room by room: what to pack, what's fragile or valuable, boxes and labels, what to let go of, and a record for the movers' insurance.",
      argsSchema: z.object({
        moveDate: z.string().optional().describe("When you move, e.g. 2027-03-15"),
        from: completable(z.string(), placeNames).optional().describe("The property you're moving out of; leave out for all of them"),
      }),
    },
    ({ moveDate, from }) =>
      say(
        `Help me plan our move${moveDate ? ` on ${moveDate}` : ""}${from ? ` out of "${from}"` : ""}, using Ferret. Today is ${todayFor(v)}.

1. Call list_locations, then list_items for each room${from ? ` in "${from}"` : ""} — every page — and inventory_report for what each room is worth.
2. Room by room, sort what's there: fragile (glass, electronics, art, instruments), valuable (the most expensive things, which I may want to carry myself and photograph before the move), and big things that need the movers.
3. Suggest what I might sell, give away or throw out instead of moving: things not seen in a long time (list_items with notSeenSince), duplicates, things marked "can't find it". Only suggestions — I decide.
4. Suggest boxes per room. Boxes are things with isContainer: true; when I pack one, add it with create_item in its room, put the things in it with bulk_update_items (they're then wherever the box is), and offer a QR label for it with attach_label so anyone can scan it to see what's inside.
5. Make a timeline back from the move date: what to pack first (out of season, rarely used), what last (kitchen, bathroom, bedding).
6. At the end, a short list of the valuable things with their values, for the movers' insurance.
7. After the move, things can be moved to their new rooms with bulk_update_items, a whole box at a time.

${limits(v)}`,
      ),
  );

  server.registerPrompt(
    "pack_for_a_trip",
    {
      title: "Pack for a trip",
      description: "Goes through a kit (camping, travel, emergency): what's there, what can't be found, what's still to get, then packs it as you go.",
      argsSchema: z.object({
        kit: completable(z.string(), kitNames).optional().describe("The kit, e.g. Camping; leave out to pick one"),
        trip: z.string().optional().describe("What it's for, e.g. Yellowstone in June"),
      }),
    },
    ({ kit, trip }) =>
      say(
        `Help me pack ${kit ? `the "${kit}" kit` : "a kit"}${trip ? ` for ${trip}` : ""}, using Ferret.

1. ${kit ? `Call kits with kit "${kit}"` : "Call kits to list them and ask me which one; then call kits with its name"}. Kits are tags used as kits; if there's none that fits, I can make one in Ferret (a tag's page → Use as a kit).
2. Tell me what's in it, where each thing is kept (belongsIn), what's already packed or away, what's marked "can't find it", and what's still to get.
3. Suggest anything a trip like this usually needs that isn't in the kit — as suggestions only.
4. Go through it with me: as I confirm each thing is in the bag, pack it with pack_kit (itemIds${trip ? `, note "${trip}"` : ""}); if I can't find one, say where it should be and mark it with mark_seen status "missing" only if I say so.
5. When I'm back, unpack_kit puts everything back, and its answer says where each thing goes.

${limits(v)}`,
      ),
  );
}
