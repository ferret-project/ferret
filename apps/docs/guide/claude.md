# Claude and the API

## Claude

Ferret speaks **MCP**, so Claude can look things up and keep your inventory up to date for you: *"where did we put the
tent?"*, *"add the new blender, it was $89 at Target"*, *"what maintenance is due this month?"*, *"we used the last
furnace filter"*.

1. **Household & settings → Claude & API → New key.** Name it, choose what it can do and when it expires:
   - **Everything**: look, ask, add, change and remove.
   - **Add and change, no removing**: never deletes a thing, marks it gone (sold, thrown out…) or merges two. For
     letting Claude keep things up to date without worrying it will tidy something away.
   - **Read-only**: can look and ask, but not change anything.
2. Copy the key straight away — Ferret only shows it once.
3. Connect Claude Code with the command shown there:

   ```bash
   claude mcp add --transport http ferret https://ferret.example.lan/mcp --header "Authorization: Bearer ferret_…"
   ```

A key works for one household, acts as you, and can be revoked any time from the same page.

### claude.ai and other apps that sign in

Apps that add MCP servers by address — **claude.ai's custom connectors** (and so Claude on your phone), ChatGPT, and
other MCP clients — can **sign in to Ferret** instead of using a key:

1. In the app, add a custom connector (claude.ai: **Settings → Connectors → Add custom connector**) with your
   Ferret's MCP address, `https://ferret.example.com/mcp` — the one shown under **Claude & API**.
2. The app sends you to Ferret. Sign in if you need to, then on **Connect an app** pick the household it can use and
   whether it can **add and change things** (off: it can search and ask, but not change anything) and, if so, **remove
   things too** (off: like a key with no removing). **Allow** sends you back to the app.
3. That's it: the app stays connected (it renews its access by itself) until you disconnect it.

![Connect Claude: Claude wants to use Ferret with your account; it can use Maple Street House, with switches for Let it add and change things and Let it remove things too, and Allow or Cancel](/screenshots/connect-app-light.webp){.shot .light-only}
![Connect Claude: Claude wants to use Ferret with your account; it can use Maple Street House, with switches for Let it add and change things and Let it remove things too, and Allow or Cancel](/screenshots/connect-app-dark.webp){.shot .dark-only}

Ferret can't check what an app calls itself, so only allow one you've just asked to connect — the screen shows where
it will send you back to. Each app you allow is listed under **Claude & API → Connected apps**, where **Disconnect**
stops it at once; you also get a notice (push, your notification channels and email) whenever an app is connected.
A viewer's apps can only look, and an app loses access when you leave the household.

::: tip Reachable from the internet
claude.ai and ChatGPT connect from their own servers, so your Ferret needs an `https://` address they can reach (and
`PUBLIC_URL` set to it) — see [Away from home](../hosting/away-from-home). A Ferret only reachable at home works with
apps on your own computer instead, like Claude Code.
:::

### Claude Desktop

Claude Desktop starts its MCP servers as programs on your computer, so it reaches Ferret through Ferret's small
**bridge**, which passes each message on to your Ferret with your key. It needs [Node.js](https://nodejs.org) 26 or
newer.

1. Save the bridge somewhere it can stay, e.g. a `ferret` folder in your home folder:

   ```bash
   mkdir -p ~/ferret && curl -o ~/ferret/bridge.mjs https://raw.githubusercontent.com/ferret-project/ferret/main/contrib/mcp-bridge/bridge.mjs
   ```

2. In Claude Desktop, **Settings → Developer → Edit Config** opens `claude_desktop_config.json`. Add Ferret, with your
   Ferret's address and the key:

   ```json
   {
     "mcpServers": {
       "ferret": {
         "command": "node",
         "args": ["/Users/you/ferret/bridge.mjs"],
         "env": {
           "FERRET_URL": "https://ferret.example.lan",
           "FERRET_API_KEY": "ferret_…"
         }
       }
     }
   }
   ```

   Use the full path to `bridge.mjs`. On Windows, double each backslash, as JSON needs:
   `"C:\\Users\\you\\ferret\\bridge.mjs"`.

3. Quit Claude Desktop completely and open it again. Ask *"what's in the garage?"* to try it.

If it doesn't show up:

- **Claude Desktop can't find Node** (common on a Mac with Node from Homebrew): put its full path as `"command"` —
  `which node` in a terminal prints it, e.g. `/opt/homebrew/bin/node`.
- **Your Ferret's certificate is from your own authority** (a LAN address): add
  `"NODE_EXTRA_CA_CERTS": "/path/to/your-ca.pem"` to `env`.
- **Settings → Developer** shows whether Ferret is running, and opens its log.

Claude Desktop's **Connectors** (Settings → Connectors → Add custom connector) work too, without the bridge, when your
Ferret has an `https://` address Claude's servers can reach — see
[apps that sign in](#claude-ai-and-other-apps-that-sign-in) above.

### What Claude can do

With a full key, Claude can find things (by words and meaning, and from receipts and manuals), look at an item's
photos, add and change things — one at a time or many at once, from a photo you give it, or by looking up a barcode —
say what [needs attention](./attention), scan a room from its photo ([room scan](./room-scan)), and look after places,
categories, QR labels, warranties and claims, maintenance (and pass on how-to videos), [repairs](./repairs) and service
providers, what's [coming up for replacement](./replacements), a thing's [life](./finding-things#a-thing-s-life) and
notes on it (*"how old is the water heater, and what's been done to it?"*), recalls, stock and the shopping list, lending,
collections, insurance limits, [room reviews](./room-review) (*"found the passport"*, *"let's go through the garage"*),
[kits](./kits) (*"I've packed the camping kit"*, *"the cooler's in the car"*), your own [reading](./reading)
(*"I finished Dune last night"*, *"what am I reading?"*), and your
[Paperless inbox](./paperless) (*"what's waiting from Paperless?"*, *"put the fridge manual on the fridge"*).
With a **read-only** key it only gets the tools that look and ask; with **no removing**, everything but `remove`, and
it's told no if it tries to mark something gone. A few things stay in the app: managing keys,
members and invitations, share links, webhooks, pairing codes, settings and backups.

Claude asks before deleting anything, deleted things wait 30 days in [Recently deleted](./recently-deleted), and
suggestions read from photos and documents are applied only once you've said yes.

### Ready-made prompts

Ferret also gives Claude a few ready-made jobs that take several steps. In Claude, they're in the **+** menu (or type
`/` in Claude Code) under Ferret:

| Prompt | What Claude does |
| --- | --- |
| **Get a room ready for an insurance claim** | Goes through a room, or the whole home, for missing values, receipts, serial numbers and photos, checks your [insurance limits](./insurance-report), then fills the gaps in with you |
| **Get ready for the season** | Maintenance due, supplies running low and the seasonal things to get out, as one checklist; marks jobs done as you do them |
| **Plan a move** | Room by room: fragile and valuable things, what you might let go of, boxes with [QR labels](./labels), a timeline, and a list of valuables for the movers' insurance |
| **Pack for a trip** | Goes through a [kit](./kits): what's there, what can't be found, what's still to get, and packs it as you go |

Claude looks first and changes things only once you've said yes. With a read-only key it only reports what it found.

### Other MCP clients

Ferret's MCP server is at `/mcp` on your Ferret's address (Streamable HTTP). Clients that can send a header take the
address and the key — as `Authorization: Bearer ferret_…` or `X-API-Key: ferret_…`:

```json
{
  "mcpServers": {
    "ferret": {
      "type": "http",
      "url": "https://ferret.example.lan/mcp",
      "headers": { "Authorization": "Bearer ferret_…" }
    }
  }
}
```

Clients that only start a local program and talk to it over stdio — Docker's MCP Toolkit, desktop apps' config files —
can use the small bridge in
[`contrib/mcp-bridge`](https://github.com/ferret-project/ferret/tree/main/contrib/mcp-bridge): it runs with Node or
Docker, takes `FERRET_URL` and `FERRET_API_KEY`, and forwards each message to your Ferret. It holds nothing itself.

Ferret is listed in the [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.ferret-project/ferret`,
so directories built on it can find it; you fill in your Ferret's address and a key.

On a hosted Ferret, API keys (Claude and scripts) may come with some plans only — see [Plan and usage](./plan-and-usage).

## The API

Scripts can use the same key with the REST API at `/api/v1`. The [API reference](../api/) (also linked from that
page) lists every endpoint, with a ready-to-copy request in curl, JavaScript or Python and what comes back; find one by
typing part of its name. A few things — managing keys, your sign-in security, [Download everything](./download-everything),
backups — need a real sign-in, not a key.

[Apps that sign in](#claude-ai-and-other-apps-that-sign-in) can use the REST API as well as `/mcp`: their access token
(`Authorization: Bearer ferret_at_…`) works like a key — one household, maybe read-only or with no removing, and never a real sign-in.

The API is also described as **OpenAPI 3.1** at `/api/v1/openapi.json` — import it into
Postman, Bruno or Insomnia, or generate a client from it.

## Other ways to connect

| To… | Use |
| --- | --- |
| Search, see what needs doing and add things from your Mac's menu bar | [Ferret Menu](./mac) |
| Show counts on a home dashboard (Heimdall, Homepage) | `GET /api/v1/summary` — [Home dashboards](../hosting/dashboards) |
| Get maintenance in a calendar app | the calendar feed — [Reminders](./reminders#calendar) |
| Have Ferret tidy up after a change, or tell you as things happen | [Automating Ferret](./automating) |
| Tell n8n, Home Assistant or a script when things change | [Webhooks](./webhooks) and [recipes](./automating#recipes) |
| Send reminders to ntfy, Pushover, Telegram… | [Other apps](./reminders#other-apps) |
| Bring in devices and rooms from Home Assistant | [Importing](./importing#home-assistant) |
| Load or move things in bulk | a spreadsheet, [importing](./importing#a-spreadsheet-csv) and the [insurance report's CSV](./insurance-report) |
| Take everything with you | [Download everything](./download-everything): JSON, CSV and the files |
