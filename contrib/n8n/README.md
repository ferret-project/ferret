# Ferret and n8n

Workflows to import into [n8n](https://n8n.io), started by a Ferret
[webhook](https://github.com/ferret-project/ferret/blob/main/apps/docs/guide/webhooks.md).

| Workflow | What it does |
| --- | --- |
| [`ferret-messages.json`](ferret-messages.json) | Checks each delivery's signature, then turns what needs attention (running low, maintenance due or overdue, warranties and support ending, return windows, recalls, things due back) into a title, message and link for your chat app |

Import it in n8n: **Workflows → Create → ⋯ → Import from URL**, with
`https://raw.githubusercontent.com/ferret-project/ferret/main/contrib/n8n/ferret-messages.json` (or download the file
and **Import from File**). The note on its canvas has the steps:

1. **From Ferret**: a *Header Auth* credential, e.g. `X-Ferret-Token` and a long random value. n8n turns away
   anything without it.
2. **Sign it again**: a *Crypto* credential with the webhook's signing secret as *Hmac Secret*.
3. Replace **Send it** with your app's node (Telegram, Discord, Slack, ntfy…), using `{{ $json.title }}`,
   `{{ $json.message }}` and `{{ $json.url }}`.
4. Activate it and copy the webhook's **Production URL**.

In Ferret, add a webhook to that address with the events you want and, under **A header of its own**, the same
header name and value. **Send a test** sends a "Ferret is connected" message.

Deliveries that aren't signed with your secret, or are more than 5 minutes old, are ignored. While you rotate the
secret, either signature is accepted. The help's
[Automating Ferret](https://github.com/ferret-project/ferret/blob/main/apps/docs/guide/automating.md) page has more
recipes.
