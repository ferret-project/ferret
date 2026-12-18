/**
 * What each webhook event's body looks like (lib/webhooks.ts sends them): the `webhooks` section of the OpenAPI
 * document, and checked against every delivery the tests make (test/webhooks.test.ts, test/automation.test.ts) — so a
 * field added to an event and not here fails a test. Objects are strict for that reason.
 */
import { WEBHOOK_EVENTS, type WebhookEvent, importSources, itemDispositions, loanDirections, readingFormats, readingServerKinds } from "@ferret/shared";
import { z } from "zod";

const id = z.string();
const day = z.string().describe("A date, yyyy-mm-dd");
const link = z.string().describe("A link into the app on your Ferret");
const named = z.object({ id, name: z.string() }).strict();

/** Where a thing is: its place (id and path) and the box it's in. */
const place = {
  location: z.object({ id, path: z.string().nullable().describe("e.g. Home › Garage › Shelf") }).strict().nullable(),
  containerItemId: id.nullable().describe("The box (a thing) it's in"),
  container: named.nullable().describe("The box it's in: id and name"),
};

const item = z
  .object({
    id,
    name: z.string(),
    brand: z.string().nullable(),
    model: z.string().nullable(),
    quantity: z.number().int(),
    ...place,
    categoryId: id.nullable(),
    valueCents: z.number().int().nullable().describe("What it's worth, in cents of `currency`"),
    currency: z.string().describe("The household's currency (ISO 4217)"),
    disposition: z.enum(itemDispositions).nullable().describe("Set once it's gone: sold, given away, thrown out…"),
    url: link,
  })
  .strict()
  .describe("A thing: ids, names and plain details — never notes");

const itemLink = z.object({ id, name: z.string().nullable(), url: link }).strict();

/** The "needs attention" events: the bell's words for it, its day and the thing it's about. */
const attention = (what: string) =>
  z
    .object({
      id: id.describe(`The ${what}'s id`),
      title: z.string(),
      detail: z.string(),
      date: day.nullable(),
      severity: z.enum(["urgent", "soon"]),
      itemId: id.nullable(),
      item: itemLink.optional().describe("The thing it's about, when there is one"),
      url: link.nullable(),
    })
    .strict();

const loan = z
  .object({
    id,
    direction: z.enum(loanDirections),
    person: z.string(),
    since: day,
    dueOn: day.nullable(),
    returnedOn: day.nullable(),
    kept: z.boolean().describe("A borrowed thing that became yours"),
    item: itemLink,
    url: link,
  })
  .strict()
  .describe("Never the note or the borrower's email");

const summary = z.string().describe("What changed, in the words its history uses");

/** Each event's `data`. */
export const WEBHOOK_DATA = {
  "item.created": z.object({ item }).strict(),
  "item.updated": z.object({ item, summary }).strict(),
  "item.moved": z.object({ item, from: z.object(place).strict().describe("Where it was"), summary }).strict(),
  "item.gone": z.object({ item, disposedOn: day.nullable(), summary }).strict(),
  "item.deleted": z.object({ item: named }).strict(),
  "items.imported": z
    .object({ import: z.object({ batchId: id, source: z.enum(importSources), name: z.string(), created: z.number().int(), url: link }).strict() })
    .strict(),
  "stock.low": z.object({ item, quantity: z.number().int(), minQuantity: z.number().int().nullable(), out: z.boolean().describe("None left") }).strict(),
  "stock.restocked": z.object({ item, quantity: z.number().int(), minQuantity: z.number().int().nullable() }).strict(),
  "task.due": z.object({ task: attention("task") }).strict(),
  "task.overdue": z.object({ task: attention("task") }).strict(),
  "task.done": z
    .object({
      task: z
        .object({ id, title: z.string(), doneOn: day, nextDueOn: day.nullable().describe("null for a one-off"), item: itemLink.nullable(), url: link })
        .strict()
        .describe("Never the note or the cost"),
    })
    .strict(),
  "warranty.ending": z.object({ warranty: attention("warranty") }).strict(),
  "support.ending": z.object({ support: attention("device") }).strict(),
  "return.closing": z.object({ return: attention("thing") }).strict(),
  "recall.found": z.object({ recall: attention("recall match") }).strict(),
  "loan.started": z.object({ loan }).strict(),
  "loan.returned": z.object({ loan }).strict(),
  "loan.due": z
    .object({
      loan: z
        .object({ id, direction: z.enum(loanDirections), person: z.string(), dueOn: day, since: day, itemId: id, itemName: z.string(), url: link })
        .strict(),
    })
    .strict(),
  "kit.packed": z.object({ kit: named, items: z.array(named).describe("What was packed") }).strict(),
  "kit.unpacked": z.object({ kit: named, items: z.array(named).describe("What was put back") }).strict(),
  "book.finished": z
    .object({ item: named, person: z.string().nullable(), format: z.enum(readingFormats), finishedOn: day })
    .strict()
    .describe("Never ratings or to-read lists"),
  "library.synced": z
    .object({
      server: z.object({ id, name: z.string(), kind: z.enum(readingServerKinds) }).strict(),
      titles: z.number().int(),
      added: z.number().int(),
      linked: z.number().int().describe("Matched to your books"),
      toCheck: z.number().int().describe("Left for you to check"),
    })
    .strict(),
} satisfies Record<WebhookEvent, z.ZodType>;

/** `ping`: Send a test. */
const PING = z.object({ webhook: named }).strict();

/** When each is sent (the help's table, guide/webhooks.md). */
const WHEN: Record<WebhookEvent | "ping", string> = {
  "item.created": "A thing is added.",
  "item.updated": "A thing is changed.",
  "item.moved": "A thing moves to another place or box (sent as well as item.updated).",
  "item.gone": "A thing is marked sold, given away, donated, thrown out, lost or stolen.",
  "item.deleted": "A thing is deleted.",
  "items.imported": "Things were imported (one event per batch, not one per thing).",
  "stock.low": "A count falls to its \"keep at least\", or runs out, so it's on the shopping list.",
  "stock.restocked": "A count goes back above its \"keep at least\" (or up from nothing), so it's off the shopping list.",
  "task.due": "Maintenance is due within a week (or a month, if you're short of the part it uses). Sent once.",
  "task.overdue": "Maintenance is past its day. Sent once.",
  "task.done": "Maintenance is marked done.",
  "warranty.ending": "A warranty ends within 30 days. Sent once.",
  "support.ending": "A tracked device's security updates stop within 90 days (or stopped in the last 30). Sent once.",
  "return.closing": "A return window closes within a week. Sent once.",
  "recall.found": "A product recall matches one of your things. Sent once.",
  "loan.started": "Something is lent or borrowed.",
  "loan.returned": "Something lent comes back, something borrowed is given back, or a borrowed thing becomes yours.",
  "loan.due": "Something you borrowed is due back within 3 days, or something you lent is past its day. Sent once.",
  "kit.packed": "Things in a kit are packed.",
  "kit.unpacked": "Things in a kit are put back.",
  "book.finished": "Someone finishes a book.",
  "library.synced": "New titles came in from one of your book servers.",
  ping: "Send a test, from the webhook's settings or `POST /webhooks/{id}/test`.",
};

/** A whole delivery's body. */
export function webhookBody(type: WebhookEvent | "ping") {
  return z
    .object({
      id: id.describe("The event's id: the same in every retry of it (and the Ferret-Event-Id header) — ignore one you've handled"),
      type: z.literal(type),
      version: z.literal(1).describe("Changes only if the format changes in a way a receiver would notice"),
      createdAt: z.string().describe("When it happened (ISO 8601)"),
      household: named,
      data: type === "ping" ? PING : WEBHOOK_DATA[type],
    })
    .strict();
}

/** For tests: throws, with what's wrong, unless `body` is what its type says it is. */
export function checkWebhookBody(body: { type: string }) {
  if (body.type !== "ping" && !(WEBHOOK_EVENTS as readonly string[]).includes(body.type)) throw new Error(`Unknown webhook event ${body.type}`);
  const result = webhookBody(body.type as WebhookEvent | "ping").safeParse(body);
  if (!result.success) throw new Error(`${body.type} doesn't match lib/webhook-payloads.ts: ${JSON.stringify(result.error.issues)}`);
}

const HEADERS = [
  { name: "Ferret-Event", description: "The event's type (ping for a test)" },
  { name: "Ferret-Event-Id", description: "The event's id" },
  { name: "Ferret-Delivery", description: "This delivery's id (each retry of it has the same one)" },
  {
    name: "Ferret-Signature",
    description:
      "`t=…,v1=…`: t is the Unix time it was signed; v1 is the HMAC-SHA256, in hex, of t, a dot and the raw body, keyed with the webhook's secret. For a day after a rotation, a second v1 made with the old secret. Turn away one more than 5 minutes old.",
  },
];

/** The OpenAPI 3.1 `webhooks` section: what Ferret POSTs to a webhook's address, one entry per event. */
export function webhooksSection(toJsonSchema: (schema: z.ZodType) => unknown) {
  const out: Record<string, unknown> = {};
  for (const type of [...WEBHOOK_EVENTS, "ping"] as const) {
    out[type] = {
      post: {
        tags: ["Webhook events"],
        summary: type,
        description: `${WHEN[type]}\n\nPOSTed to the webhook's address with \`Content-Type: application/json\`, plus its own header if it has one. Links (\`url\`) are whole addresses on your Ferret.`,
        operationId: `webhook${type.replace(/(^|\.)(\w)/g, (_, _d: string, c: string) => c.toUpperCase())}`,
        parameters: HEADERS.map((h) => ({ in: "header", required: true, schema: { type: "string" }, ...h })),
        requestBody: { required: true, content: { "application/json": { schema: toJsonSchema(webhookBody(type)) } } },
        responses: { "2XX": { description: "Taken. Anything else (or no answer in 15 seconds) is tried again later." } },
      },
    };
  }
  return out;
}
