# Adding things

## One at a time

![The Add something sheet: type it in, add from photos, from a receipt, scan a barcode, walk through a room, import, blank QR labels](/screenshots/add-light.webp){.shot .light-only}
![The Add something sheet: type it in, add from photos, from a receipt, scan a barcode, walk through a room, import, blank QR labels](/screenshots/add-dark.webp){.shot .dark-only}

Type a name into **Add an item…** on the home screen (or in a room, a category or a tag, to add it there) and press
Enter. Then fill in what you know on the item's page: brand, model, serial number, where it is, what you paid, what
it's worth, notes.

With the AI features, **+ Add → Type it in** also takes a sentence — *"DeWalt drill, garage top shelf, bought last
March for $129"* — and fills in the fields from it ([Describe it](./ai#describe-it)). In a thing's **Edit**, **Read a
label or receipt** fills them from a photo ([Read a label](./ai#read-a-label)).

## From photos

**Add from photos** opens the camera or your photo library (on Android it asks which), and takes several photos from the
library at once: each is a different thing, or choose
**All of one thing** for its front, its label and its receipt together
([Several photos of one thing](./ai#several-photos)). They go to [the inbox](#the-inbox), where Ferret reads them
before anything is added.

## From a receipt

**+ Add → From a receipt** takes a photo or a PDF of one receipt, invoice or order: a till receipt, an emailed
invoice, an online order. It goes to [the inbox](#the-inbox) too. Once Ferret has read it, **Add the things on it…**
lists every product with its price, brand and model. Untick what you don't want and correct anything, then tap
**Add**. Each becomes a thing, bought that day, with its own copy of the receipt. Products that are already in Ferret
(added from the same order before, or the same product bought around then) start unticked, marked **Already in
Ferret**. A receipt for just one thing can be added as that thing, or put on one you have.

## The inbox {#the-inbox}

![The Inbox: a kitchen receipt read as a receipt with 4 things on it, with Add the 4 things on it, and photos of a drill and its label read as a DeWalt DCD771C2 cordless drill, with Already in Ferret? and Add it](/screenshots/inbox-light.webp){.shot .light-only}
![The Inbox: a kitchen receipt read as a receipt with 4 things on it, with Add the 4 things on it, and photos of a drill and its label read as a DeWalt DCD771C2 cordless drill, with Already in Ferret? and Add it](/screenshots/inbox-dark.webp){.shot .dark-only}

Photos and receipts you add wait in the **Inbox** (in the menu, under *Add things*) while Ferret reads them: what a
photo shows, any text on it (a label, a model number), a receipt's products. Nothing is added until you choose, for
each one:

- **Add it**: a new thing, with the name, brand and model Ferret read already filled in. Correct them and choose
  where it is first. Opened from a room, a box, a category or a tag, it goes there unless you change it.
- **Already in Ferret?**: when you may have it already (the same barcode, model or name), Ferret offers to put the
  photos on that thing instead. **Put on a thing…** lets you pick any thing.
- **Add the things on it…**: for a receipt with several products (see [From a receipt](#from-a-receipt)).
- **Discard**: tap it twice to remove the photos or receipt. Nothing was added, so nothing else changes.

Anything Ferret read but you didn't fill in waits on the new thing's page as a suggestion, as with any photo. What's
still in the inbox is counted under [To confirm](./ai#to-confirm), so you can come back to it later.

Two ways of adding don't use the inbox:

- **Without a vision model** on the server, Add from photos makes a **New item** for each photo straight away, since
  there's nothing to read them with. From a receipt is only offered when the server can read receipts.
- **[Walk through a room](./walkthrough)** makes a New item for each photo as you go, so you can keep photographing;
  you name them in its own review afterwards.

Each suggestion shows a small picture of the photo or document it was read from (tap it to see it bigger), so you
can tell which photo was which, whatever the phone named it.
**Dismiss** hides them; changed your mind? **Show the suggestions from your files**, where the card was, brings them
back as they were (it's there while they'd still tell you something new).

## Photos and documents on an item

On an item's page:

- **Photos** — take one with the camera or drop files in.
- **Documents** — receipts, manuals, warranty cards: a PDF, or a photo of the paper. Ferret reads the text, so you can
  search for anything in them, and it suggests details it found — the price and date on a receipt, how long a
  warranty lasts, maintenance a manual recommends.
- **Add from a web address** — paste the address of a photo or a PDF (a product photo, a manual online). Only photos and
  PDFs are accepted, and only from the public internet.

Tap a document to open it in Ferret's own viewer: a PDF page by page, with the magnifiers to zoom, **Share** to save
it to your phone (Files, Books) or send it to another app, and **Close** to come back. On a computer the arrow button
opens it in a browser tab instead. Opened from a [search inside the thing](./finding-things#searching-one-thing), a
manual opens at the page that matched, with your words highlighted.

Tap a photo to see it **full screen**: swipe (or ‹ › and the arrow keys) between photos, double-tap — or **+** — to zoom
in and drag to look around (handy for a serial number), and open the original to save it. Its caption is what Ferret
read off it.

**Crop a photo** to just the thing — one item on a busy shelf, a label: tap the crop button on its top-left corner, drag
the box onto it and its corners to fit (tick **Square** for how photos show in lists), and **Save crop**. The crop is
added as a new photo and, unless you untick it, becomes the **main photo** — the thing's picture in lists, marked
**Main** on its page. The original stays. To make any photo the main one as it is, open the same button and tap **Use as
main photo, uncropped**. A crop keeps what Ferret read in the original, so removing the original afterwards loses
nothing.

After **Take photo** or **Scan document**, Ferret shows the photo before adding it: **Use photo** as it is, drag the
corners in and **Use crop** to keep just part of it, or **Retake**. A photo that was never read (added before AI was set
up, say) has a ✨ button to have Ferret read it.

Uploads are encrypted on the server.

## By barcode

Tap the **barcode** button next to the search box and point the camera at a barcode. If you already have something
with that barcode, Ferret opens it. If not, it suggests a name — from things your household saved before, or from an
online product database if whoever runs Ferret turned that on — and you can add it.

## Links

An item can keep web links: the maker's product page, the manual online, where you bought it. YouTube videos about it
go in its **How-to videos** instead (**How-to video** on its page), where they play inside Ferret — see
[How-to videos](./maintenance#videos).

Selling it? Add your listing's link — eBay, Facebook Marketplace, Craigslist, OfferUp, Mercari, Poshmark, Kijiji,
Gumtree or Vinted — and tick **My listing**: its button reads **Your eBay listing** (and so on), and a drafted listing
says it's already listed. For eBay, the thing's page also shows how it's doing — see
[your own listing](./past-things#your-own-listing).

The other way round, the **link** button (**Copy link**) in the bottom corner of a thing's details copies its address in Ferret, to paste wherever it helps: the
password manager entry for its login or Wi-Fi, a note, a message to someone in your household. The link opens the thing
for anyone signed in to your household, and nobody else.

### Where its password is

The router's admin login, the NAS, the printer's Wi-Fi, a software licence: keep the password in your password
manager, and put a link to its entry on the thing. Ferret keeps only the link, never the password.

1. Open the entry in your **Bitwarden** or **Vaultwarden** web vault and copy the address from the address bar. It ends
   in `#/vault?itemId=…`.
2. Paste it under the thing's **Links** (**Edit**).

Its button on the thing's page shows a key and reads **Password in Bitwarden**, or **Password in your vault** with your
vault's address when it's your own server. It opens the entry in the web vault, which asks you to sign in as usual. Only
people who can open your vault can see the password, and anyone else who sees the link learns only where your vault is.

For the way back, paste the thing's Ferret link (**Copy link**) into the entry's **website** field in Bitwarden: its
apps have a button there that opens it, so from the router's password on your phone you're one tap from the router in
Ferret.

::: warning Not a Send link
Bitwarden's **Share via link** makes a *Send*: a copy of what's in the entry, with the key to read it inside the link.
Saved on a thing, anyone who can see the thing — or [Download everything](./download-everything) — could open it.
Ferret warns when you paste one; link the entry in your vault instead.
:::

The **⋯** beside **Edit** at the top of a thing's page holds what you do less often: marking it
[seen or missing](./finding-things), [away](./kits), a [note](./finding-things#notes-on-a-day), adding another like it,
[merging](./ai#possible-duplicates) it with a duplicate, printing or exporting it, and looking for its manual.

![A thing's ⋯ menu: Still here, Can't find it, Away for now…, Add a note, Add another like this, Merge with…, Print or export, and Look for its manual on archive.org](/screenshots/thing-menu-light.webp){.shot .light-only}
![A thing's ⋯ menu: Still here, Can't find it, Away for now…, Add a note, Add another like this, Merge with…, Print or export, and Look for its manual on archive.org](/screenshots/thing-menu-dark.webp){.shot .dark-only}

**Print or export**, in the **⋯** menu on its page, puts everything about the thing on one page: its details, notes, links, warranties
and claims, maintenance and when it was done, repairs, loans, stock, photos, documents and history. Untick what you
don't want (the details are always there), then:

- **Download signed PDF** — a PDF Ferret draws itself, signed with your household's key. It opens in any PDF reader;
  the bottom of it shows the key and its fingerprint.
- **Download signed ZIP** gives you the same sheet as a `.md` file and the signed PDF, with a `files` folder of its
  photos and documents, an `item.json` with the same details as data, and a signature from your household's key. The
  `.md` opens in any notes app, and the whole ZIP can go into a password manager entry as an attachment.
- **Print** prints the page as you see it. A PDF saved from the print dialog isn't signed — use Download signed PDF
  when you'll want to prove it hasn't changed.

### Checking a signed export

Each ZIP can prove nothing in it has changed since Ferret made it. Open a terminal in the unzipped folder and run:

```bash
ssh-keygen -Y verify -f allowed_signers -I ferret -n ferret-export -s SHA256SUMS.sig < SHA256SUMS
shasum -a 256 -c SHA256SUMS
```

The first says **Good signature**; the second says **OK** for every file. (`ssh-keygen` comes with every Mac and
Linux, and with Windows' OpenSSH.)

That proves the files match the key that came with them. To know the key is your household's, work out its
fingerprint yourself, `ssh-keygen -lf ferret-signing-key.pub`, and compare it with one you got another way:
**Settings → Household → Signing key**, or the bottom of a sheet you printed earlier. A signature shows what Ferret
held and when; it doesn't vouch for what people typed in.

A signed PDF carries its signature at its very end, after the PDF itself; the
[ferret command-line tool](https://github.com/ferret-project/ferret-cli) checks it: `ferret verify "Cordless drill.pdf"`.

The command-line tool does all of the ZIP's checks in one step too, against
fingerprints you've told it to trust: `ferret verify "Cordless drill.zip"`. With an API key it can also export
things: `ferret export "cordless drill"`.

Each household has one key. It's kept in the server's backups, so a restored Ferret signs with the same key and
older exports still check out.

## Scanning a barcode

**+ Add → Scan a barcode** opens the camera. If Ferret knows the code — someone in your household saved something with
it before, or the online product database has it — it offers the name, brand and model to add in one tap. Groceries,
cleaning supplies, batteries, light bulbs and toiletries are also looked up on
[Open Food Facts](https://openfoodfacts.org) and its sister databases, when whoever runs your Ferret has switched
[that](../hosting/server-admin#groceries-and-household-goods) on. These are the things people scan to keep
[stock](./stock) and the shopping list.

Something you added another way — from a receipt, say — has no barcode yet, so scanning its box finds nothing of
yours: tap **It's a thing I have** under the scan, pick it, and **Save the barcode on it**. Its page then shows
**From the barcode** (below), to apply what you want. If it already has a different barcode, Ferret asks before
replacing it. In a thing's editor, the button beside **Barcode** scans one in too.

If you **already have it**, Ferret says so instead of making a second one: **Add 1 (now 3)** puts one more on the
count of the thing you have (it shows in its history), and **Add as a separate item** makes a new one — say, the same
drill for the cabin. If several of your things have that code, pick which one to add to.

![From the barcode on a book: two covers, one already among its photos and ticked, with Bigger and Dismiss](/screenshots/from-barcode-light.webp){.shot .light-only}
![From the barcode on a book: two covers, one already among its photos and ticked, with Bigger and Dismiss](/screenshots/from-barcode-dark.webp){.shot .dark-only}

On a thing's page, **From the barcode** offers what the databases say that the thing doesn't have yet — the name,
brand, a typical price, the description (**More** shows all of it) — each with **Apply**, and their photos or covers:
tap one to add it (**Bigger** shows them large). One already among its photos is ticked. **Dismiss** hides the card;
**Show what the barcode found**, where it was, brings it back.

## Books

A book's barcode is its **ISBN**. When whoever runs your Ferret has switched on
[book look-ups](../hosting/server-admin#book-look-ups), scanning it (or saving a thing with it) asks Open Library — and
Google Books and Hardcover too, when your server has them — and Ferret offers the **title** and **author** (the author goes in the
brand), what it's **about** (a blurb, then its pages, publisher and year) and the **cover** as a photo, like any
barcode's suggestions. When more than one knows the book, their answers are merged detail by detail: the title most of
them agree on, the edition's publisher and pages from Open Library, a cover and blurb from whichever has one — and the
card says where it came from.

Older books, printed before ISBNs, have no barcode: **+ Add → Books by title** finds them on Open Library by title and
author (*Little Women Alcott*), or from a photo of the cover, spine or title page. It works like the
[collector catalogs](#lego-coins-and-comics): check the list, then save them all, each with its author, first year
published and cover, and a link back to Open Library.

## Music

Got a shelf of CDs or a crate of records? When whoever runs your Ferret has switched on
[music look-ups](../hosting/server-admin#music-look-ups), **+ Add → Scan music** scans them one after another: tap
**Start scanning** and go through the barcodes on the back. The camera keeps going, beeping for each one, and Ferret
looks each up on [MusicBrainz](https://musicbrainz.org) while you carry on. Tap **Done** when you're through the pile.

Then check the list. Each album shows its **cover**, **artist**, and format, year and label (*CD · 1997 · Capitol
Records*). Untick any you don't want, or remove them with **✕**. One MusicBrainz doesn't know can still be added: type
its name. One you **have already** is listed but left unticked, so it isn't added twice. Choose **where they are** and a
**category** (Ferret picks your "Music" category if you have one), then **Save**. Each becomes a thing: the album is its
name, the artist its brand, format · year · label its description, and the cover its photo (untick **Add each album's
cover** to skip those).

Nothing is added until you save, and the list survives the page reloading. When a barcode belongs to several pressings
(reissues often share one), Ferret takes the earliest official one; the description shows which.

## Trading cards

Pokémon and Magic: The Gathering cards have no barcode, so **+ Add → Scan cards** reads them instead. It's there when
whoever runs your Ferret has switched on [card look-ups](../hosting/server-admin#trading-cards). Pick the game at the
top, then:

- **Photograph a card**: front on, filling the photo. Ferret reads its name and number while you take the next one.
  **Choose photos** reads several you've already taken. Each photo counts as an AI action.
- **Or type it**: the name, and the number if you know it (*Pikachu 025/165*, *Lightning Bolt M10 146*). Then tap the
  right card.

Each card comes up with its picture, set, number, rarity and **today's market price**. Pokémon prices come from
[TCGdex](https://tcgdex.dev) and Magic prices from [Scryfall](https://scryfall.com): TCGplayer's price in dollars,
Cardmarket's in euros. In any other currency they're converted (≈) when whoever runs your Ferret has switched on
[exchange rates](../hosting/server-admin#exchange-rates). Check the list:

- **Not this printing?** shows the other cards with that name and number (reprints, promos). Pick yours.
- Choose the **finish** you have (Normal, Holofoil, Reverse holofoil, Foil…), since the price depends on it.
- **+ / −** sets how many. The same card again adds to its count instead of making another.

Choose a **collection**, category and place, then **Save**. Each card becomes a thing: its name, the game as the brand,
set and number as the model, and the card's own picture as its photo. Today's price becomes its value unless you
untick **Use today's market price**. Prices are for ungraded cards; a graded one can be worth much more, so set its
value yourself.

A card's page shows today's price, with **Update its value** when it has changed. A collection's **Update values**
lists every card whose price has moved and updates them in one go. Prices only change when you tap that; Ferret
never changes a value on its own. A collection shows **Scan cards** and **Update values** once it has cards in it
(Scan cards also while it's still empty), never on a shelf of books.

## LEGO, coins and comics

**+ Add → LEGO sets**, **Coins**, **Comics**, **Movies & TV**, **Video games** and **Records & CDs** look things up in a collector catalog. Each is there when whoever runs
your Ferret has added that catalog's [key](../hosting/server-admin#collector-catalogs). Switch between them at the top,
then:

- **Photograph one**: a LEGO box or its instructions with the set number showing, a coin, a comic's cover, or a
  film's, show's or game's case, or a record's sleeve (its back, with the catalogue number, finds the exact pressing
  best). Ferret
  reads it while you take the next one. **Choose photos** reads several you've already taken. Each photo counts as an
  AI action.
- **Or type it**: a set's number or name (*75192*, *Hogwarts Castle*); a comic's series and issue number (*Amazing
  Spider-Man 300*, *Batman (2016) 50*); for a coin, pick its **country**, add the year if you know it, and type its
  name or face value (*Washington quarter*, *2 euro*); a film's or show's title, with its year or a season if you like
  (*Dune 1984*, *Breaking Bad season 2*); a game's title (*Mario Kart 8 Deluxe*); a record's barcode, or its artist and title (*Nirvana Nevermind*). Then
  tap the right one.

LEGO sets come from [Rebrickable](https://rebrickable.com) with their picture, theme and piece count; coins from
[Numista](https://en.numista.com); comics from [Comic Vine](https://comicvine.gamespot.com) with their cover, publisher
and cover date; films and shows from [TMDB](https://www.themoviedb.org) with their poster, year, studio or network
and genres; video games from [IGDB](https://www.igdb.com) with their cover, year, publisher and platforms; records, CDs and tapes
from [Discogs](https://www.discogs.com): the exact pressing, with its label, catalogue number, country and format.
Each one links back to its page there (**On Rebrickable**, **On Numista**, **On Comic Vine**, **On TMDB**, **On IGDB**,
**On Discogs**), where the catalog has more. Check the list:

- **Not this one?** shows the other matches (another printing of a comic, a set with the same name).
- For a coin, choose its **year and mint** and its **grade** (Good to Uncirculated). Numista's estimate for that year
  and grade shows beside it, in your household's currency.
- For a film or show, choose the **format** you have (DVD, Blu-ray, 4K Ultra HD…) and, for a show, a **season** or the
  whole series. A photo of the case fills these in when it shows them.
- For a game, choose the **platform** your copy is for (Nintendo Switch, PlayStation 5…). A photo of the case picks it
  when its banner shows.
- For a record, choose its **condition** (Mint to Poor, the grading collectors use). Discogs' suggested price for that
  condition shows beside it, or, without one, the lowest price a copy is for sale at now.
- **+ / −** sets how many. The same set or comic again adds to its count.

![LEGO sets: Galaxy Explorer, set 10497 from 2022, Icons, 1,254 pieces, with its picture, a count, On Rebrickable and Not this one? 2 others](/screenshots/collect-lego-light.webp){.shot .light-only}
![LEGO sets: Galaxy Explorer, set 10497 from 2022, Icons, 1,254 pieces, with its picture, a count, On Rebrickable and Not this one? 2 others](/screenshots/collect-lego-dark.webp){.shot .dark-only}

![Coins: a 1964 D Washington Silver Quarter from Numista, graded Extremely fine, about $7.77, with On Numista](/screenshots/collect-coin-light.webp){.shot .light-only}
![Coins: a 1964 D Washington Silver Quarter from Numista, graded Extremely fine, about $7.77, with On Numista](/screenshots/collect-coin-dark.webp){.shot .dark-only}

Choose a **collection**, category and place, then **Save**. Each becomes a thing with the catalog's details, and its
link. If your household has the starter **LEGO set**, **Coin** or **Comic book** [template](collections), its fields
(set number, theme, pieces; year, mint mark, country, grade; series, issue, publisher) are filled in too. A set's,
comic's, film's or game's picture becomes its photo (a show's season gets that season's poster). Numista's coin pictures are its members' own photos, so they're shown but not
copied: photograph your own coin. A coin's estimate or a record's price becomes its value unless you untick it.

A coin's or record's page shows today's price, with **Update its value** when it has changed, and a collection's
**Update values** updates every coin, record (and trading card) whose price has moved, in one go. Values only change when you tap that.

This product uses the TMDB API but is not endorsed or certified by TMDB.

## Several of the same

Bought three of something, like a TV box for each room? Usually each should be its own thing, with its own serial
number, place, label and pairing code. On the first one's page, open the **⋯** menu and tap **Add another like this**. The editor opens with
the same name, brand, model, barcode, category, tags, price and purchase details. Serial number, place, notes and
labels start empty. Fill in what's different and tap **Add it**.

Its photos and documents (a receipt, a manual, warranty papers) come along too, unless you switch them off in the
editor. Both things show the same files, stored once, so a manual on five hard drives takes no extra space. The file
stays as long as any of them still has it.

When the barcode button next to the search box opens a thing you already have, its page asks **Is this a different
one?** and has the same **Add another** button.

## Where it came from

Each thing's page says when it was added, by whom, and how: in the app, with **Add from photos**, on a
[walkthrough](./walkthrough), by scanning its barcode, from a [QR label](./labels), from a receipt with several things on
it, by describing it in words, from a spreadsheet or Home Assistant
[import](./importing) (with the file's name), by Claude, or by a script — with the name of the API key it used. Things
added from Ferret for iPhone or [Ferret Menu](./mac) say how, as in the web app, with the app's name beside it.

To see everything added one way — say, **what Claude added**, to check its work — use **Where from** on the
**Everything** list, or tap the "by Claude" on any thing's page. Claude can list its own additions too.
