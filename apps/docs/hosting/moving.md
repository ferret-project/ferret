# Moving to a new server

A new machine, a new disk, or starting over after one died: everything Ferret knows is in three things, and the new
server needs all three.

| What | Where | Without it |
| --- | --- | --- |
| The data folder | the folder mounted at `/data` (the database and every household's files) | nothing to move — use a [backup](./backups#restoring) instead |
| `FILES_KEY` | `.env`, or `secrets.json` in the data folder if [Ferret made it](./configuration#secrets) | **every photo and document stays unreadable**; the database alone still opens |
| `.env` and `compose.yaml` | the folder you run `docker compose` in | you set Ferret up again by hand |

`FILES_KEY` is the one that can't be made again. If you don't have it written down, make a
[key file](./backups#a-key-file-for-files-key) on the old server **before** you take it apart.

## From a running server

The simplest move: copy the data folder as it is.

1. On the old server, make a key file if you haven't (`docker compose exec -it ferret node dist/cli.js key export /backups`)
   and note the fingerprint: `docker compose exec ferret node dist/cli.js key fingerprint`.
2. Stop Ferret so nothing is written while you copy: `docker compose stop ferret`.
3. Copy the data folder, `.env` and `compose.yaml` to the new machine (`rsync -a`, or a USB disk), keeping the owner:
   the container runs as user 1000 (`sudo chown -R 1000:1000 ./data` on the new machine).
4. On the new machine: `docker compose up -d`. Ferret updates the database to its own version if the new image is newer.
5. Check it: `docker compose exec ferret node dist/cli.js key fingerprint` prints the same fingerprint as step 1, and a
   thing's photos open.

## From a backup

When the old server is gone, or its disk is damaged:

1. Put `.env` and `compose.yaml` on the new machine, with the backups folder mounted at `/backups` as before.
2. If `FILES_KEY` was in `.env`, it's back. If Ferret made it, write it into the new data folder from your key file:
   `docker compose run --rm -v ./ferret-key-<fingerprint>.json:/key.json ferret node dist/cli.js key recover /key.json /data`.
3. Check the backup, then restore it ([Restoring](./backups#restoring) has the steps):
   `docker compose run --rm ferret node dist/cli.js backup check`.
4. Start Ferret and open a thing's photos.

Every backup names the `FILES_KEY` it was made with. `backup check` and `backup restore` stop with that key's
fingerprint if the one you set is different, and Ferret won't start on a data folder whose files were sealed with
another key. So a wrong key is caught before anything changes, never halfway through.

## If the address changes

Keep `PUBLIC_URL` the same when you can: point your DNS name at the new machine and nothing else changes.

If the address does change, set the new `PUBLIC_URL` and expect:

- **Passkeys** are tied to the address: people sign in with their password or an emailed link, then add a passkey
  again. [Single sign-on](./single-sign-on) needs the new redirect address registered with your provider.
- **Printed labels** hold the address they were printed from in their QR code: point the old name at the new server
  too, or reprint them.
- **Calendar feeds, share links and borrower links** use the new address once they're sent again; ones already handed
  out keep the old one.
- **Push notifications**: each phone or browser turns them on again from the new address.
- **Claude and other apps** need the new address for `/mcp`. Ones connected with an API key keep their key; ones
  connected by signing in to Ferret connect again.

## Smart search

Search indexes rebuild themselves. If smart search's vector store moves too, or you point Ferret at a new collection,
Ferret notices on start and embeds everything again in the background ([AI features](./ai)).
