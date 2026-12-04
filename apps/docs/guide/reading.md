# Reading

Ferret keeps track of the books you own like anything else: where each one is, what it's worth, who borrowed it. On
top of that, everyone in the household can keep their **own reading**: what they're reading, how far they've got, what
they've finished and what they want to read next.

## Which things are books

A thing is a book when it has a book's barcode (its ISBN, starting 978 or 979) or was looked up as a book or comic.
Scan the barcode on the back to add one: Ferret fills in the title, author and cover. Its page then has a
**Your reading** card.

## On a book's page

- **Start reading** (or **Read it again**): a read starts today.
- **How far (%)**: where you are, for the printed copy, the e-book or the audiobook. Saving progress starts a read if
  you hadn't.
- **Finished it** or **Didn't finish**: ends the read today.
- **Want to read**: puts it on your to-read list.
- **Stars**: your rating; tap the same star again to clear it.
- **Your reads**: each time you read it, with when it ended. **×** removes one (it asks first).

Under that, you see who else in the household is reading it or has (*Anna is reading it*). Your to-read list and
ratings are yours alone, and none of it goes in the thing's history.

Viewers keep their own reading too — it's the one thing a viewer can change.

## The Reading screen

**Reading** (in the menu under Lists) is your shelf:

- **Continue**: what you're reading now, furthest along first.
- **To read**: your list.
- **Books read this year**: what you've finished since January.
- **Series**: [collections](./collections) whose books are numbered.
- **Recently added**: the household's newest books.
- **The household this year**: how many books each person finished.

## Series

A series is a [collection](./collections). Give each book its **Number in the collection** (and, if you like, how
it's **Shown as**: *Vol. 3*) in its editor, and the collection lists them in order. Books you don't have yet go on the
collection's want list.

## Elsewhere

- [Ask Ferret](./finding-things) knows your own reading: *what was I reading last spring?*, *have I read Dune?*
- [Claude](./claude) can see and change your reading (*"I finished Dune last night"*); a read-only key only sees it.
- [Home dashboards](../hosting/dashboards) get `booksReadThisYear`; [webhooks](./webhooks) get `book.finished`.
- [Download everything](./download-everything) includes your own reading (not other people's).
