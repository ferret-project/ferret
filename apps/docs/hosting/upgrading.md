# Upgrading

```bash
docker compose pull ferret
docker compose up -d ferret
```

Ferret updates its database on start, so there's nothing else to run. Your data folder, `.env` and backups are left as
they are.

Ferret is one page, so a tab or installed app left open across the upgrade keeps running the version it loaded. When it
comes back into view (and every 15 minutes while it's open) it checks, and says **A new version of Ferret is ready**
with **Reload**.

Before a big upgrade, take a backup first: **Settings → Server → Back up now**.

Releases are numbered like Home Assistant's — year, month, then a count within the month: `2026.10.0`, `2026.10.1`,
then `2026.11.0`. Each is an image tag (`ghcr.io/ferret-project/ferret:2026.10.0`, or
`ferretproject/ferret:2026.10.0` on Docker Hub) and a release on GitHub listing what
changed; **Settings → Server**'s error details say which one is running.

`latest` is always the newest release. To upgrade only when you choose, set `FERRET_TAG` in `.env` to a release
(`FERRET_TAG=2026.11.2`) and change it when you want the next one.

To go back to an older version, set `FERRET_TAG` in `.env` to that version and restore the backup taken before the
upgrade — a database that a newer Ferret has updated may not work with an older one.
