# Automating Ferret

Ferret can take care of a few things by itself, tell you when something happens, and tell your other apps so they can
act. From the least set-up to the most:

| You want… | Use |
| --- | --- |
| Ferret to tidy up after a change (a lent thing gets a due date, a sold thing leaves its kits) | [Do it for us](#do-it-for-us) |
| To hear when someone else does something, as it happens | [Tell me right away](./reminders#tell-me-right-away) |
| To hear what's due or ending | [Reminders](./reminders): the daily reminder, the weekly summary and the calendar |
| Another app to act: Home Assistant, n8n, a script | [Webhooks](./webhooks) and the [recipes](#recipes) below |
| To ask or change things from somewhere else | [Claude and the API](./claude) |

Ferret doesn't have a rule builder of its own. The apps above already do that well, and Ferret tells them everything
they need.

## Do it for us

![Settings → Household: the Do it for us card, with switches such as Moving a thing counts as seeing it and Gone things let go of what's open](/screenshots/do-it-for-us-light.webp){.shot .light-only}
![Settings → Household: the Do it for us card, with switches such as Moving a thing counts as seeing it and Gone things let go of what's open](/screenshots/do-it-for-us-dark.webp){.shot .dark-only}

**Household & settings → Household → Do it for us**. Each switch is off until the household's owner or an admin turns
it on, and what it does is written into the thing's [history](./finding-things#a-thing-s-life), as if you'd done it
yourself.

| Switch | What Ferret does |
| --- | --- |
| **Moving a thing counts as seeing it** | When someone moves a thing to another place or box (editing it, **Move here**, moving several at once), its **Last seen** becomes that moment, as **Moved … by …**. Things carried along inside a moved box don't count: nobody looked at them. Imports and Ferret's own work don't count either. |
| **Lent things are due back** | Lending something without a due date gives it one, a few weeks later (you choose 1 to 12). In the app the date is filled in for you, and you can clear it. Claude and scripts get it when they don't say. A due date means the [borrower's reminders](./lending) and `loan.due` work. Only for things you lend, not things you borrow: whose it is decides that. |
| **Gone things let go of what's open** | Marking a thing sold, given away, donated, thrown out, lost or stolen ends its open loan and takes it out of its [kits](./kits) (and "packed" with one). Otherwise a sold ladder can stay "lent to Sam" for ever. |
| **Restocking is buying** | Restocking something with a **keep at least** that was on the [shopping list](./stock#shopping-list) sets its purchase date to that day. Only things with a keep-at-least (filters, batteries, coffee), so a counted set of chairs keeps the day you bought it, and its age and the insurance report stay right. |

Nothing here is ever decided by AI.

## Recipes

Each recipe starts with a [webhook](./webhooks): **Household & settings → Claude & API → Webhooks → Add**, with the
receiver's address and the events named. Addresses on your own network (`http://homeassistant.local:8123/…`) can only be
added by [whoever runs your Ferret](./webhooks#addresses-on-your-own-network).

### The shopping list on a Home Assistant to-do list

What runs low goes onto a to-do list (the **Shopping list**, or any other), and it's ticked off when it's restocked.

1. In Home Assistant: **Settings → Automations & scenes → Blueprints → Import blueprint**, and paste
   `https://raw.githubusercontent.com/ferret-project/ferret/main/contrib/home-assistant/ferret-shopping-list.yaml`.
2. **Create automation** from it: make up a long, random **Webhook ID** (`ferret-k3v9q2m8x7…`) and pick the to-do list.
3. In Ferret, add a webhook to `http://homeassistant.local:8123/api/webhook/<your webhook ID>` with the events
   `stock.low` and `stock.restocked`.
4. **Send a test**, then use the last of something with a [keep at least](./stock).

Something already on the list isn't added twice. Ticking it off in Home Assistant doesn't change Ferret: restock it in
Ferret (a scan, or **+** on its count) when you've bought it.

### A recall to your phone

```yaml
alias: Ferret — recall to my phone
triggers:
  - trigger: webhook
    webhook_id: ferret-recall-q8w2e7r5    # make your own
    allowed_methods: [POST]
    local_only: true
conditions:
  - condition: template
    value_template: "{{ trigger.json.type == 'recall.found' }}"
actions:
  - action: notify.mobile_app_your_phone   # your phone's notify action
    data:
      title: "Possible recall: {{ trigger.json.data.recall.item.name }}"
      message: "{{ trigger.json.data.recall.detail }}"
      data:
        url: "{{ trigger.json.data.recall.url }}"
```

The webhook's event: `recall.found`. (To be told on your phone without Home Assistant, use
[Tell me right away](./reminders#tell-me-right-away).)

### What needs attention, in a chat app (n8n)

A ready-made n8n workflow checks each delivery's signature and turns what needs attention into a message: running
low, maintenance due or overdue, warranties and security updates ending, return windows closing, recalls and things
due back.

1. In n8n: **Workflows → Create → ⋯ → Import from URL**, and paste
   `https://raw.githubusercontent.com/ferret-project/ferret/main/contrib/n8n/ferret-messages.json`.
2. Follow the note on its canvas: a **Header Auth** credential on **From Ferret**, a **Crypto** credential with the
   webhook's signing secret on **Sign it again**, and your chat app's node (**Telegram**, **Discord**, **Slack**, or an
   **HTTP Request** to ntfy) in place of **Send it**, using <code v-pre>{{ $json.title }}</code>,
   <code v-pre>{{ $json.message }}</code> and <code v-pre>{{ $json.url }}</code>.
3. Activate it, and in Ferret add a webhook to its production address with the events you want (`task.overdue`,
   `stock.low`, `recall.found`…) and the same header under [A header of its own](./webhooks#a-header-of-its-own).
4. **Send a test**: your chat app gets "Ferret is connected".

Each overdue task is sent once. To nag every day until it's done, add a **Schedule Trigger** that calls
`GET /api/v1/attention` with an [API key](./claude#the-api) and posts the maintenance it lists.

### A warranty ending into your calendar (n8n)

1. A **Webhook** node, in a Ferret webhook with `warranty.ending` (sent 30 days before).
2. A **Google Calendar** (or **CalDAV**) node: **Create event**, starting <code v-pre>{{ $json.body.data.warranty.date }}</code>,
   titled <code v-pre>Warranty ends: {{ $json.body.data.warranty.item.name }}</code>.

For maintenance, the [calendar feed](./reminders#calendar) is simpler.

### Who has what, in a spreadsheet (n8n)

A Ferret webhook with `loan.started` and `loan.returned`, then a **Google Sheets** node: **Append row** for
`loan.started` (<code v-pre>{{ $json.body.data.loan.item.name }}</code>, `person`, `since`, `dueOn`) and **Update row**,
matched on `loan.id`, for `loan.returned` (`returnedOn`).

### Your own script

Any small web server can take a webhook. Check the [signature](./webhooks#checking-the-signature), then branch on
`type`. To change things in Ferret from the script, call the [API](/api/) with a key.
