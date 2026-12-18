# Ferret and Home Assistant

Blueprints for Home Assistant automations started by a Ferret [webhook](https://github.com/ferret-project/ferret/blob/main/apps/docs/guide/webhooks.md).

| Blueprint | What it does |
| --- | --- |
| [`ferret-shopping-list.yaml`](ferret-shopping-list.yaml) | Puts what runs low on a to-do list, and ticks it off when it's restocked (`stock.low`, `stock.restocked`) |

Import one in Home Assistant: **Settings → Automations & scenes → Blueprints → Import blueprint**, with the file's raw
address, e.g. `https://raw.githubusercontent.com/ferret-project/ferret/main/contrib/home-assistant/ferret-shopping-list.yaml`.
Then make an automation from it, and add the webhook in Ferret. The help's
[Automating Ferret](https://github.com/ferret-project/ferret/blob/main/apps/docs/guide/automating.md) page has the
steps and more recipes.
