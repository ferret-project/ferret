# Coming up for replacement

Water heaters, fridges, laptops and roofs all wear out eventually, and they're rarely cheap. Ferret estimates when
each thing is likely to need replacing, so the big expenses don't come as a surprise.

These are **estimates** to plan with, not advice. Plenty of things last much longer than usual, and nothing here
tells you to replace something just because it's old.

## How Ferret works it out

For each thing:

- **How long it should last**, the first of:
  - what you set on the thing itself (**Edit → Lasts (years)**),
  - what you set on its category or a parent category (**Categories & tags → edit a category → Things in it last**),
  - the typical life of its kind, which Ferret knows for about 65 kinds of household thing: a water heater
    about 10 years, a fridge 13, a dishwasher 10, a furnace 18, a roof 22, a laptop 5, a TV 8. It goes by the
    thing's name, then its category's.
- **When its life started**: the day it was installed (**Edit → Installed on**), else the day it was bought, or, if
  you recorded neither, the day it was added to Ferret. A water heater bought in March and installed in May counts
  from May; one that came with the house can have the install date the inspection report gives.
- **What replacing it might cost**: its *To replace new* price if you set one, otherwise what you paid, otherwise
  what it's worth, times how many there are.

Accessories and supplies (a TV stand, filters, bags, blades) and [parts of other things](./stock) don't get a
typical life of their own. Neither do boxes, or things you no longer have.

## On a thing's page

![A TV's page: its Value section shows what it cost, what it's worth now, about $1,800 to replace new, and a typical life of about 8 years, likely due around 2033](/screenshots/thing-value-light.webp){.shot .light-only}
![A TV's page: its Value section shows what it cost, what it's worth now, about $1,800 to replace new, and a typical life of about 8 years, likely due around 2033](/screenshots/thing-value-dark.webp){.shot .dark-only}

In its **Value** section, with what it cost and what it's worth: *Lifespan — Typical life of a refrigerator: about 13
years · Likely due around 2034*, and *To replace new — about $1,500*. Once it's past that: *Past its typical life*. If the kind is wrong, or yours is built to last, set
**Lasts (years)** on it.

## Coming up for replacement

**Coming up for replacement** (in the menu under Insurance, or **See all** in the dashboard's *Keeping track* card) lists what's past
its typical life, then each of the next ten years, with what replacing those things might cost in total. The
dashboard shows the next five years at a glance.

Things Ferret has no typical life for are counted at the bottom. Give their category a lifespan to include them.

[Claude](./claude) can answer *"what big expenses are coming up?"* from the same forecast.

## Software updates

A phone, tablet, watch or e-reader can still work fine and stop being safe to use: once its maker stops sending
security updates, it's time to plan a replacement. When whoever runs your Ferret has switched on
[device support](../hosting/server-admin#device-support), a thing that looks like a device
[endoflife.date](https://endoflife.date) knows (a Pixel, iPhone, iPad, Galaxy, Apple Watch, Kindle, Surface,
Raspberry Pi…) gets a **Software updates** card on its page: *Is this a Google Pixel 6 Pro? Security updates until
October 1, 2026.*

- **Yes — remind me before updates stop** tracks it. The card then shows the date, and the [bell](./attention) says
  so from 90 days before until 30 days after. Makers sometimes extend support, and the date follows.
- **It isn't** if the model is wrong: it isn't offered for that thing again. Fixing the thing's name or model (with
  the generation, e.g. "Kindle Paperwhite (11th generation)") gets a better match.

A match needs the model's whole name in the thing's brand, name and model, so a vague name like "Kindle" gets
nothing. Ferret downloads endoflife.date's public lists; nothing about your things is sent.
