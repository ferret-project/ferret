# Reading

Ferret keeps track of the books you own like anything else: where each one is, what it's worth, who borrowed it. On
top of that, everyone in the household can keep their **own reading**: what they're reading, how far they've got, what
they've finished and what they want to read next.

## Which things are books

A thing is a book when it has a book's barcode (its ISBN, starting 978 or 979) or was looked up as a book or comic.
Scan the barcode on the back to add one: Ferret fills in the title, author and cover. Its page then has a
**Your reading** card.

## On a book's page

![A book's Your reading card: reading since Dec 3, Read in Kavita, Finished it, its copies on the book servers and the e-book's progress from Kavita](/screenshots/book-reading-light.webp){.shot .light-only}
![A book's Your reading card: reading since Dec 3, Read in Kavita, Finished it, its copies on the book servers and the e-book's progress from Kavita](/screenshots/book-reading-dark.webp){.shot .dark-only}

Under the title, the read you're on says where you are: *Reading since Dec 3 · E-book* (or *Finished Nov 2*).

- **Start reading** (or **Read it again**): a read starts today.
- **Read in Kavita** (🎧 **Listen in Audiobookshelf**): while you're reading a book that's on one of your
  [book servers](#your-book-servers), opens it there at your place.
- **How far are you?** (or **Update** beside the bar): where you are, for the printed copy, the e-book or the
  audiobook. Saving progress starts a read if you hadn't, and a read started as the printed copy becomes an e-book or
  audiobook read when that's what you give progress for (unless the printed copy has progress of its own). Under the
  bar it says where the number came from — *You set it* or *From Kavita*. The newer number wins: one you typed stays
  until you read on in Kavita.
- **Finished it** or **Didn't finish**: ends the read today.
- **Want to read**: puts it on your to-read list.
- **Stars**: your rating; tap the same star again to clear it.
- **Your reads** (folded under the card): each time you read it, with when it ended. **×** removes one (it asks first).

Under that, you see who else in the household is reading it or has (*Anna is reading it*). Your to-read list and
ratings are yours alone, and none of it goes in the thing's history.

Viewers keep their own reading too — it's the one thing a viewer can change.

## The Reading screen

![The Reading screen: Continue with a play button on each cover, books read this year, and the Discworld series, 2 of 48](/screenshots/reading-light.webp){.shot .light-only}
![The Reading screen: Continue with a play button on each cover, books read this year, and the Discworld series, 2 of 48](/screenshots/reading-dark.webp){.shot .dark-only}

**Reading** (in the menu under Lists) is your shelf:

- **Continue**: what you're reading now, furthest along first. A book on one of your
  [book servers](#your-book-servers) has a button on its cover — ▶ to read, 🎧 to listen — that opens it there: in
  Kavita's reader at your place, on Audiobookshelf's page with its player, or the book's page on the others. Where a server keeps
  your place, the small refresh at the cover's bottom left reads it from there now.
- **To read**: your list.
- **Books read in** this year (*7 books read in 2026*): what you've finished since January.
- **Series**: [collections](./collections) whose books are numbered.
- **Recently added**: the household's newest books (those you're reading are under Continue instead).
- **The household this year**: how many books each person finished.

## Series

A series is a [collection](./collections). Give each book its **Number in the collection** (and, if you like, how
it's **Shown as**: *Vol. 3*) in its editor, and the collection lists them in order. Books you don't have yet go on the
collection's want list.

## Your book servers

![Book servers in Settings: Calibre, Kavita and Komga, each with its titles and when it was synced, and your own progress coming from Kavita](/screenshots/book-servers-light.webp){.shot .light-only}
![Book servers in Settings: Calibre, Kavita and Komga, each with its titles and when it was synced, and your own progress coming from Kavita](/screenshots/book-servers-dark.webp){.shot .dark-only}

If your e-books, comics or audiobooks live on a server of their own, connect it in **Household & settings → Household →
Book servers**, and each book you own shows its copies there, with a button to read or listen on that server.

| Server | How Ferret signs in |
| --- | --- |
| **Calibre** (its content server) | Nothing, or a user name and password if you turned sign-in on — set its authentication to *Basic*, not *Digest* |
| **Kavita** | Your API key (Kavita → Settings → Account) |
| **Audiobookshelf** | An API key (Audiobookshelf → Settings → API Keys); its book libraries are read, not podcasts |
| **Komga** | An API key (Komga → Account → API keys), or your email and password |
| **Calibre-Web**, **Calibre-Web-Automated** | Your user name and password (OPDS must be on in Calibre-Web's settings) |
| **BookLore** | An OPDS user (BookLore → Settings → OPDS) |
| **Another OPDS feed** | The feed's address, and a user name and password if it asks |

Ferret checks the address and sign-in straight away (*Kavita refused the sign-in — check the key*), then reads the
server's catalog, and again every few hours, or when you tap the refresh button beside it. A user of its own for Ferret, allowed only
to read, is best: Ferret keeps the key or password sealed, never shows it again, and never uses it through an API key or
Claude. An address on your own network can only be connected by whoever runs this Ferret.

Ferret only reads the catalog: it never downloads books, keeps covers or changes anything on the server.

### How titles find your books

- **By ISBN**: a title with the ISBN that's on your copy's barcode.
- **By series and number**: an issue or volume with the same series and number as a thing numbered in a
  [collection](./collections) of that name — comics often have no ISBN.
- **By title and author**: the same title, and an author with the same surname, when exactly one of your books fits.
  E-books often have another edition's ISBN, and OPDS feeds give none, so this is how most match.

When more than one of your books has that title, the book's page asks **Is this it?** — tap **It's this book**, or
**No**. The titles that found the book show on its page under **On your book servers**, one button each to open it
there. A wrong match goes with **Wrong book?** → **Not this book**, and Ferret won't make it again. A title that matches none of your
books stays out of Ferret, except that **scanning its ISBN** says *Already on Kavita as an e-book* — handy in a shop.

When Ferret didn't find a book's copy — another title, no ISBN — tap **Find it on your book servers…** on the book's
page: it searches every server's titles by words of the title or author, or an ISBN, and **It's this book** links the
one you pick (one linked to another of your books says so, and moves here). Just put it on the server? **Look again
now** reads every server straight away instead of waiting for the next sync, every few hours.

### Your own Kavita or Audiobookshelf account

Kavita and Audiobookshelf keep each person's progress, so under one of them everyone can **Connect your account…** with
their own API key (Kavita: your user menu → **Settings → Account → API Key**; Audiobookshelf: **Settings → API Keys**,
made for your own user). Then:

- **What you read or listen to there shows in your reading**: part way through is your e-book or audiobook progress,
  and finishing it there marks it finished here. It's read every few hours, when you open the Reading screen, and when
  you tap the refresh button on *Your progress comes from here* — or the small one beside a book's bar, which reads it
  for that book's server right away. The newer number wins: a number you typed in Ferret stays until you read on
  there; the first time, the server's wins if it's further along.
- **Finished it** in Ferret marks it finished there, and *Not reading it* marks it unfinished again.

Only titles that found one of your books count. Your key is yours alone — no one else in the household sees or uses it,
and viewers can connect theirs too. **Forget my key…** stops it; what it brought into your reading stays.

A title taken off the server shows as *no longer on Kavita*, and goes after 30 days. **Change… → Disconnect…** removes the
server's titles from your books; your own reading stays.

## Elsewhere

- [Ask Ferret](./finding-things) knows your own reading: *what was I reading last spring?*, *have I read Dune?*
- [Claude](./claude) can see and change your reading (*"I finished Dune last night"*); a read-only key only sees it.
- [Home dashboards](../hosting/dashboards) get `booksReadThisYear`; [webhooks](./webhooks) get `book.finished` and
  `library.synced`.
- Search finds a book by its copies too: *dune audiobook*, *frankenstein e-book*.
- [Download everything](./download-everything) includes your own reading (not other people's).
