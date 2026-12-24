# Finding things

## Search

![Searching for drill: three matches, one found by the words on its label photo](/screenshots/search-light.webp){.shot .light-only}
![Searching for drill: three matches, one found by the words on its label photo](/screenshots/search-dark.webp){.shot .dark-only}

The search box finds things by any word in them — name, brand, model, serial number, notes, tags, place — and by the
text **inside their photos and documents** (a receipt, a label, a manual). Part of a serial number is enough.

You can type a question as you'd say it: *"how many furnace filters do I have?"*, *"where did I put the dyson?"*.
The words around it are left out. When nothing has every word, things with most of them are shown (three in four).
Words that appear nowhere in your things still count, so *"sewing machine"* doesn't bring up the espresso machine.

If whoever runs Ferret has turned on smart search, it also finds things by **meaning**: *"something to make holes"*
finds the drill.

A misspelt word — *"vacum"* — gets **Did you mean vacuum?** above the results, from the words your own things,
places and tags use; tap it to search that instead.

Things whose own name, details or photos have your words come before things only their manuals mention: *"television"*
finds the TV before the vacuum whose manual warns about television interference. Manuals mention everything, though,
so in a shop full of them a word can still bring up every tool whose manual says it. Turn off
**Include manuals & receipts** above the results to match only the things themselves (their names, details, notes and
photos). This device remembers the choice.

Searching from a room, a category or a tag looks only in there — **Search everywhere** under the box widens it.

Documents and photos of a property, a room or a maintenance task — the inspection report, the insurance policy — show
under **In documents** below the things when their name or text matches (searching everywhere, with manuals & receipts
on). See [Documents and photos of a place](./places-and-boxes#files).

### Getting around quickly

| | |
|---|---|
| <kbd>/</kbd> or <kbd>⌘</kbd> <kbd>K</kbd> (<kbd>Ctrl</kbd> <kbd>K</kbd>) | Jump to the search box, from anywhere in Ferret (on a thing's page: search inside it) |
| <kbd>Esc</kbd> | Clear the search (again: leave the box) — or tap the **✕** |
| <kbd>↓</kbd> / <kbd>↑</kbd> | Move through the results; <kbd>Enter</kbd> opens one, <kbd>Esc</kbd> goes back to the box |
| <kbd>Enter</kbd> in the box | Search now, and go to the results |

A search stays in the page's address, so **Back** from a thing returns to your results, and a search can be
bookmarked or shared with the household. Tapping the empty box shows your **recent searches** on that device.

## A thing's life

![A water heater's page: Its life shows it bought in 2021 for $899, then below Today the next flush due and that it's likely due for replacement around 2031](/screenshots/its-life-light.webp){.shot .light-only}
![A water heater's page: Its life shows it bought in 2021 for $899, then below Today the next flush due and that it's likely due for replacement around 2031](/screenshots/its-life-dark.webp){.shot .dark-only}

Once a thing has more than one moment to tell (bought and installed, a repair, a dated note…), its page shows **Its
life**: what happened to it, dated by when it happened rather than when it was typed in, by year:

- when it was **bought** and **installed** (**Edit → Installed on**: for a water heater, a furnace, or an appliance
  that came with the house),
- its **photos**, on the day they were taken (read from the photo itself; one without that date goes on the day it
  was added), so you can see it new, after the leak, before you sold it,
- your **notes**, each on its own day,
- moves, warranties, repairs, maintenance done, warranty claims, lending and borrowing, and when it went.

Below **Today** is what's ahead: the last day to return it, when its warranty ends, the next maintenance due (overdue
in orange), and roughly when it's likely due for [replacement](./replacements). The most recent moments show first;
**Show earlier moments** opens the rest. Tap a photo to see it full screen.

### Notes on a day

**Add a note** (on Its life, or in the thing's **⋯** menu) keeps something you noticed or were told, on the day it's
about: *Anode rod looked worn*, *Pilot light went out twice this week*, *The installer said to flush it every year*.
The date is today unless you change it, so you can add something from years back too. Tap a note to change or remove
it. Notes are found by search, and Claude can read them and add them (*"note on the furnace that the pilot light keeps
going out"*). **Notes** in **Edit** stay for what's always true of a thing: its settings, where the spare key is.

## A thing's history

At the bottom of every item's page, **History** lists what happened to it, newest first: when it was added, each edit
in words (*Moved Drill: Garage → Basement*, *value $80.00 → $95.00*), photos and documents, warranties and claims,
maintenance done, and stock used or bought — with who did it, and whether through Claude or the API. **Show all**
opens the rest. It stays for things you no longer have, too. When the thing's life shows above it, the history waits
behind **Show the record of changes**. Claude can read it as well: *"when did we move the
ladder?"*

## Energy use

When whoever runs your Ferret has switched on [ENERGY STAR look-ups](../hosting/server-admin#energy-star-look-ups), an
appliance with its brand and model number filled in (or its barcode) shows an **ENERGY STAR** card on its page if it's
certified: how many kWh it uses a year, how that compares with the US standard (a furnace: its efficiency), and a link
to its page on ENERGY STAR. If your server has electricity prices, it also says roughly what that costs a year at the
average home rate in your state (give the property an address with its state). Model numbers there often end in asterisks, which stand for any letter (the colour or a
version), so check yours is the same series.

## Last seen

Each time someone scans a thing's [QR label](./labels), barcode or pairing code, taps **Still here** on its page (the **⋯** menu), or
checks it in a [room review](./room-review), Ferret notes when, and who. Its page says so under *Added…*, and
**Everything → Last seen** finds what nobody has seen in a month, six months or a year. More in
[Room review and last seen](./room-review#last-seen).

## Ask Ferret

Ask a question in plain words — *"when does the dishwasher warranty end?"*, *"where's the camping stove?"* — and
Ferret answers from your inventory and its documents, with the items it used. (Needs the AI features; see
[AI features](../hosting/ai).)

It also reads the [documents of your house, rooms and maintenance](./places-and-boxes#files) — *"how old is the water
heater?"* can be answered from the inspection report. Those are found by the words in your question, so use the words
the document would: *water heater*, not *the thing that makes hot water*.

For a how-to question — *"how do I descale the espresso machine?"* — Ferret reads the whole section of the manual
that covers it (every step, its sub-sections and its warnings) and answers with the steps as a numbered list. The
document it used shows with that section's name, *brava-manual.pdf · 11 Descaling*; tap it to open the manual at that
page, your words marked. When a section is too long to read in full, the answer says the rest is in the document. Check
the steps against the manual, especially safety warnings — it's an AI's reading.

## Searching one thing

On a thing's page, the search at the top (or <kbd>/</kbd>, <kbd>⌘K</kbd>) searches **inside that thing** rather than
everything: its documents (a manual answers with the section it's in: *"8.2 Cleaning and bag inspection"*), the text
read from its photos, its warranties, and its description and notes. The words are highlighted; tap a passage to read
all of it, or **Open the document**: a PDF opens at that passage's page with your words marked, and the arrows at the
top go to the other pages that have them. (A scanned PDF has no text to mark — Ferret read it with its own text
recognition — so it opens at the start.)

Documents open in Ferret's own viewer, also from a thing's page: zoom with the magnifiers, **Share** to save the file
to your phone or open it in another app, **Close** to go back. On a computer the arrow button opens it in a browser
tab instead.

**Ask about this item** answers a question from that thing alone — *"how do I reset it when it shuts off?"*, *"what
doesn't the protection plan cover?"* — and shows the documents it used. It counts as an AI action, like Ask Ferret.
To search everything instead, switch to **Everything** at the top (or press <kbd>⌘K</kbd> again): your words go to the
home screen's search.

## Browsing

- **Home** shows what your things are worth — over time (a running total by when things were bought, or added if
  there's no date: what you have now, so things you've sold or lost don't count) and by category — what's missing for a
  claim, warranties ending soon and recent changes.
- **Everything** lists every item, 50 to a page (see below).
- **Places** goes property by property, room by room.
- A category or tag page lists what's in it.

## Everything

**Filter** by where things came from, what they're missing, category, place, tag or when they were last seen, and
choose the **order** — last changed, newest, name, most valuable, bought most recently, scanned most recently or not
seen the longest. On a
phone these are under **Filter and sort**. Or [describe it in plain words](./ai#describe-what-you-re-looking-for):
*tools bought last year over $100*.

On a computer or tablet, Everything is a **table** (switch to **List** at the top right if you'd rather). Click a column
heading — Name, Value, Bought — to sort by it; click again to reverse. Click a row to see the thing **at a glance** beside
the table (its photo and details) without leaving the list; its name opens its page.

**Fold big categories** (at the top) shows each category with ten or more of the things in view as one row — a few of
its photos, how many and what they're worth — before everything else, so a shelf of 60 filament spools or a coin
collection doesn't take pages. Tap the row to see what's in it. Filtering by a category opens it, while categories
inside it can still fold. Each device remembers the choice, and searches are never folded.

### Changing many things at once

Tick the things in the table (the box in the heading ticks the whole page). On a phone, or in the list, tap
**Select** at the top, then tap each thing (or **Select all** for the page) — **Done** when you've finished. Then:

- **Move** — to another place. Things in a box come out of it; a box takes its contents along.
- **Category** — give them all one category.
- **Tag** / **Remove tag**.
- **Analyze** — the AI reads their photos and documents it hasn't read yet: ones added before the AI was set up, or
  that it couldn't read. They go one at a time in the background, and the suggestions wait on each thing's page. Shown
  when your server has AI ([AI helpers](./ai#reading-a-photo-or-document-again)).
- **Delete** — they go to Recently deleted, where they can be brought back for 30 days.

Each thing's history records the change. Viewers don't get the tick boxes or Select.
