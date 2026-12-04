# Home dashboards

Ferret can show a few numbers on your home dashboard — how many things you have, what they're worth, how many need
attention, and what's on the shopping list. Dashboards ask `GET /api/v1/summary` with an
[API key](../guide/claude#the-api); it answers counts and the total only, never what anything is or where:

```json
{ "household": "Our house", "things": 412, "valueCents": 3864500, "currency": "USD", "needsAttention": 3, "urgent": 1, "toBuy": 2, "booksReadThisYear": 7 }
```

Make a **read-only** key for it (Settings → Claude & API), bound to the household you want to see. `needsAttention`
is everything in the bell; `urgent` is the part of it that's due or overdue; `booksReadThisYear` counts the books
anyone in the household finished this year ([Reading](../guide/reading)).

## Heimdall

Ferret is in [Heimdall](https://heimdall.site)'s own list of apps: its tile shows **Things** and **Attention**
(everything in the bell).

1. In Heimdall, **Add an application** → **Ferret** (Heimdall downloads the app the first time you pick it).
2. **URL**: Ferret's address (`https://ferret.example.lan/`); turn on the config and give it the **API key**; **Test**
   says whether it got through.
3. If Ferret's certificate is from your own authority, turn on Heimdall's Settings → *Skip TLS verification*, or
   give Heimdall's container your authority's certificate.

If your Heimdall can't reach the internet, add the app by hand instead: copy `contrib/heimdall/Ferret` from Ferret's
repository into Heimdall (linuxserver's image, a container called `heimdall`), and **Upload an icon** (`ferret.svg`
from the same folder) when you add it — Heimdall won't save it otherwise:

```sh
docker cp Ferret heimdall:/config/www/SupportedApps/Ferret
docker exec heimdall php /app/www/artisan register:app Ferret
```

## Homepage

[Homepage](https://gethomepage.dev)'s `customapi` widget reads the same summary:

```yaml
- Ferret:
    href: https://ferret.example.lan
    icon: ferret.png
    widget:
      type: customapi
      url: https://ferret.example.lan/api/v1/summary
      headers:
        X-Api-Key: ferret_…
      mappings:
        - field: things
          label: Things
          format: number
        - field: valueCents
          label: Value
          format: number
          scale: 0.01
          prefix: $
        - field: needsAttention
          label: Attention
          format: number
```

`icon: ferret.png` is Ferret's icon from [Dashboard Icons](https://dashboardicons.com), which Homepage finds by name
(`ferret.svg` works too).

Any other dashboard that can read JSON with a header (Homarr, Dashy, Glance…) works the same way: the address, and
`X-Api-Key` (or `Authorization: Bearer`) with the key. Most of them can use the same icon, as `ferret` from Dashboard
Icons or straight from `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/ferret.svg`.
