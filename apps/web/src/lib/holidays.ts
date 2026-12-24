/**
 * Holidays the home dashboard greets (Overview.tsx `HolidayCard`): the mascot dressed for the day and one of a few
 * lines about it. Each holiday is a window of days on this device's calendar; the first in this list that's on wins.
 * US-only days are shown only to households in the US (`inUnitedStates`): a household in Warsaw isn't greeted for
 * Thanksgiving. Lunar New Year and Hanukkah follow their own calendars through `Intl` (no tables to keep up); where the
 * browser can't, they're skipped. The pictures are the ferret-videos repo's brand/mascot/holiday-*.jpg cut out.
 * Dismissing one hides it until that holiday comes round again (per device).
 */
import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

const pictures = import.meta.glob<string>("../assets/holidays/holiday-*.webp", { eager: true, import: "default" });
const pictureOf = (id: string) => pictures[`../assets/holidays/holiday-${id}.webp`];

export interface Holiday {
  id: string;
  /** "Happy Thanksgiving!" */
  title: MessageDescriptor;
  /** Two or three lines; one is picked at random, and the card's button shows the next. */
  quotes: MessageDescriptor[];
  /** Only for households in the US. */
  us?: boolean;
  /** The day its window starts (yyyy-mm-dd) if `day` is in it, else null. */
  on: (day: Date) => string | null;
}

// ── Dates ────────────────────────────────────────────────────────────────────

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** The `n`th `weekday` (0 = Sunday) of `month` (0-based); n = -1 is the last. */
export function nthWeekday(year: number, month: number, weekday: number, n: number) {
  if (n < 0) {
    const last = new Date(year, month + 1, 0);
    return addDays(last, -((last.getDay() - weekday + 7) % 7));
  }
  const first = new Date(year, month, 1);
  return addDays(first, ((weekday - first.getDay() + 7) % 7) + (n - 1) * 7);
}

/** Western Easter Sunday (the anonymous Gregorian algorithm). */
export function easter(year: number) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), date = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, date);
}

/** A window of `days` days starting on `start(year)`: this year's, or last year's when it runs into January. */
const span = (start: (year: number) => Date, days = 1) => (day: Date) => {
  const today = midnight(day).getTime();
  for (const year of [day.getFullYear(), day.getFullYear() - 1]) {
    const s = start(year);
    if (today >= s.getTime() && today < addDays(s, days).getTime()) return iso(s);
  }
  return null;
};
const fixed = (month: number, date: number, days = 1) => span((y) => new Date(y, month - 1, date), days);
const JAN = 0, FEB = 1, MAR = 2, MAY = 4, JUN = 5, SEP = 8, NOV = 10;
const MON = 1, THU = 4, SUN = 0;

/** A date on another calendar, or null where the browser doesn't know it. */
function partsOn(calendar: "hebrew" | "chinese", day: Date, month: "long" | "numeric") {
  try {
    const parts = new Intl.DateTimeFormat(`en-u-ca-${calendar}`, { month, day: "numeric" }).formatToParts(day);
    return { month: parts.find((p) => p.type === "month")?.value, day: Number(parts.find((p) => p.type === "day")?.value) };
  } catch {
    return null;
  }
}

/** Hanukkah's eight days, from 25 Kislev (its first candle is lit the evening before). */
const hanukkah = (day: Date) => {
  for (let back = 0; back < 8; back++) {
    const d = addDays(midnight(day), -back);
    const p = partsOn("hebrew", d, "long");
    if (p?.month === "Kislev" && p.day === 25) return iso(d);
  }
  return null;
};

/**
 * New Year's Eve through the third day of the Chinese calendar's first month. The eve also covers browsers whose
 * calendar puts the first day a day late (ICU says 2027-02-07; it's the 6th).
 */
const lunarNewYear = (day: Date) => {
  for (let back = -1; back < 3; back++) {
    const d = addDays(midnight(day), -back);
    const p = partsOn("chinese", d, "numeric");
    if (p?.month === "1" && p.day === 1) return iso(d);
  }
  return null;
};

/** Tax Day: April 15, or the Monday after when it falls on a weekend. */
const taxDay = (y: number) => {
  const d = new Date(y, 3, 15);
  return d.getDay() === 6 ? addDays(d, 2) : d.getDay() === 0 ? addDays(d, 1) : d;
};

// ── The holidays, first match wins ───────────────────────────────────────────

export const HOLIDAYS: Holiday[] = [
  {
    id: "christmas",
    on: fixed(12, 24, 2),
    title: msg`Merry Christmas!`,
    quotes: [
      msg`The best gifts come with a receipt. Snap a photo of it before the wrapping paper goes out.`,
      msg`Peace on earth, and the tape, scissors and spare batteries exactly where you left them.`,
      msg`Ferret checked his list twice. Everything's where it should be.`,
    ],
  },
  {
    id: "new-year",
    on: fixed(12, 31, 2),
    title: msg`Happy New Year!`,
    quotes: [
      msg`New year, same you, but now you'll always know where the good scissors are.`,
      msg`Resolution idea: one shelf a week. By December, Ferret knows the whole house.`,
      msg`Cheers to a year of finding things on the first try.`,
    ],
  },
  {
    id: "thanksgiving",
    us: true,
    on: span((y) => nthWeekday(y, NOV, THU, 4)),
    title: msg`Happy Thanksgiving!`,
    quotes: [
      msg`Grateful for good company, good pie, and knowing exactly which box the gravy boat is in.`,
      msg`Today's to-do list: eat, nap, repeat. Ferret's got the rest.`,
      msg`Thankful for you, and for every lid that matches its container.`,
    ],
  },
  {
    id: "black-friday",
    us: true,
    on: span((y) => addDays(nthWeekday(y, NOV, THU, 4), 1)),
    title: msg`Happy Black Friday!`,
    quotes: [
      msg`Before you buy another extension cord, check: you might own four.`,
      msg`Great deals deserve their receipts. Add them now, thank yourself at return time.`,
      msg`Shop smart: Ferret remembers what you already have.`,
    ],
  },
  {
    id: "mlk-day",
    us: true,
    on: span((y) => nthWeekday(y, JAN, MON, 3)),
    title: msg`Martin Luther King Jr. Day`,
    quotes: [
      msg`"Life's most persistent and urgent question is, 'What are you doing for others?'" — Martin Luther King Jr.`,
      msg`A day of service. Coats, blankets and canned food you don't use could warm someone else this week.`,
      msg`Ferret's packing a donation box today. Got anything to add?`,
    ],
  },
  {
    id: "groundhog",
    us: true,
    on: fixed(2, 2),
    title: msg`Happy Groundhog Day!`,
    quotes: [
      msg`Ferret saw his shadow. Six more weeks of knowing where the snow shovel is.`,
      msg`If today feels like a repeat, at least the car keys are where they were yesterday.`,
    ],
  },
  {
    id: "valentine",
    on: fixed(2, 14),
    title: msg`Happy Valentine's Day!`,
    quotes: [
      msg`Love is never having to ask "have you seen my keys?"`,
      msg`Roses are red, boxes are brown, Ferret knows where every last thing can be found.`,
      msg`Here's to the people (and things) you'd never want to lose.`,
    ],
  },
  {
    id: "lunar-new-year",
    on: lunarNewYear,
    title: msg`Happy Lunar New Year!`,
    quotes: [
      msg`A clean house welcomes good luck. Ferret's here for the tidying.`,
      msg`Wishing you a year of good fortune, good health, and nothing lost.`,
    ],
  },
  {
    id: "presidents-day",
    us: true,
    on: span((y) => nthWeekday(y, FEB, MON, 3)),
    title: msg`Happy Presidents' Day!`,
    quotes: [
      msg`George Washington kept careful records of everything at Mount Vernon. Ferret approves.`,
      msg`A long weekend: a good time to sort the garage. Or not. Ferret won't tell.`,
    ],
  },
  {
    id: "st-patricks",
    on: fixed(3, 17),
    title: msg`Happy St. Patrick's Day!`,
    quotes: [
      msg`Who needs luck when you know where everything is?`,
      msg`Ferret found a four-leaf clover. He's adding it to the inventory.`,
      msg`May your keys always be in the first pocket you check.`,
    ],
  },
  {
    id: "spring-cleaning",
    us: true,
    on: fixed(3, 20),
    title: msg`Spring is here!`,
    quotes: [
      msg`Spring cleaning season: everything you dust off, Ferret can keep track of.`,
      msg`Out with the clutter, in with the sunshine.`,
      msg`Swap the snow boots for sandals, and tell Ferret where the boots went.`,
    ],
  },
  {
    id: "april-fools",
    on: fixed(4, 1),
    title: msg`Happy April Fools' Day!`,
    quotes: [
      msg`Ferret hid your remote. Kidding! It's in the couch cushions. Probably.`,
      msg`No pranks here. Everything is exactly where Ferret says it is.`,
    ],
  },
  {
    id: "easter",
    on: span((y) => easter(y)),
    title: msg`Happy Easter!`,
    quotes: [
      msg`Ferret's tip for the egg hunt: write down where you hide them.`,
      msg`Some things are fun to hunt for. Your passport isn't one of them.`,
      msg`Hoppy Easter from Ferret!`,
    ],
  },
  {
    id: "tax-day",
    us: true,
    on: span(taxDay),
    title: msg`It's Tax Day`,
    quotes: [
      msg`Receipts in order? Ferret's been keeping them.`,
      msg`Deep breaths. Next year, add receipts as you go and today is easy.`,
    ],
  },
  {
    id: "earth-day",
    on: fixed(4, 22),
    title: msg`Happy Earth Day!`,
    quotes: [
      msg`The greenest thing is the one you already own. Repair it, lend it, or pass it on.`,
      msg`Before you buy, check: maybe someone in the house already has one.`,
      msg`Ferret's planting a seed today. What will you grow?`,
    ],
  },
  {
    id: "mothers-day",
    us: true,
    on: span((y) => nthWeekday(y, MAY, SUN, 2)),
    title: msg`Happy Mother's Day!`,
    quotes: [
      msg`To everyone who has always known where everything is: thank you.`,
      msg`Moms were finding lost things long before Ferret came along.`,
    ],
  },
  {
    id: "memorial-day",
    us: true,
    on: span((y) => nthWeekday(y, MAY, MON, -1)),
    title: msg`Memorial Day`,
    quotes: [
      msg`Today we remember those who gave everything.`,
      msg`Honoring the fallen, and the families who carry their memory.`,
    ],
  },
  {
    id: "juneteenth",
    us: true,
    on: fixed(6, 19),
    title: msg`Happy Juneteenth!`,
    quotes: [
      msg`Celebrating freedom, and the people who never stopped fighting for it.`,
      msg`A day to remember, reflect and celebrate together.`,
    ],
  },
  {
    id: "fathers-day",
    us: true,
    on: span((y) => nthWeekday(y, JUN, SUN, 3)),
    title: msg`Happy Father's Day!`,
    quotes: [
      msg`To every dad who has asked "who borrowed my tape measure?": Ferret knows.`,
      msg`Here's to the fixers, the builders, and the keepers of the toolbox.`,
    ],
  },
  {
    id: "independence-day",
    us: true,
    on: fixed(7, 4),
    title: msg`Happy Fourth of July!`,
    quotes: [
      msg`Grill, cooler, folding chairs: Ferret knows where the whole cookout is.`,
      msg`Enjoy the fireworks, and keep the pets (and ferrets) safe and calm inside.`,
      msg`Land of the free, home of the well-organized.`,
    ],
  },
  {
    id: "labor-day",
    us: true,
    on: span((y) => nthWeekday(y, SEP, MON, 1)),
    title: msg`Happy Labor Day!`,
    quotes: [
      msg`You've worked hard. Today, let Ferret do the remembering.`,
      msg`A day off, well earned. The to-do list can wait until tomorrow.`,
    ],
  },
  {
    id: "fall",
    us: true,
    on: fixed(9, 22),
    title: msg`Happy first day of fall!`,
    quotes: [
      msg`Sweater weather! Ferret knows which box they're in.`,
      msg`Time to check the furnace filter before the cold sets in.`,
      msg`Leaves are falling; your rake is in the garage. Probably. Ask Ferret.`,
    ],
  },
  {
    id: "halloween",
    on: fixed(10, 31),
    title: msg`Happy Halloween!`,
    quotes: [
      msg`The scariest thing tonight? Not knowing where last year's costumes went.`,
      msg`Boo! Did Ferret scare you? Your decorations are in the attic, by the way.`,
      msg`Trick or treat! Ferret's keeping an eye on the candy stash.`,
    ],
  },
  {
    id: "veterans-day",
    us: true,
    on: fixed(11, 11),
    title: msg`Veterans Day`,
    quotes: [
      msg`Thank you to everyone who has served.`,
      msg`Honoring the veterans in our families and communities today.`,
    ],
  },
  {
    id: "clocks-spring",
    us: true,
    on: span((y) => nthWeekday(y, MAR, SUN, 2)),
    title: msg`Clocks sprang forward`,
    quotes: [
      msg`An hour less sleep, a good day to test the smoke alarms.`,
      msg`Clocks changed? So should the smoke alarm batteries.`,
    ],
  },
  {
    id: "clocks-fall",
    us: true,
    on: span((y) => nthWeekday(y, NOV, SUN, 1)),
    title: msg`Clocks fell back`,
    quotes: [
      msg`An extra hour! Spend a minute of it testing the smoke alarms.`,
      msg`Clocks changed? So should the smoke alarm batteries.`,
    ],
  },
  {
    id: "hanukkah",
    on: hanukkah,
    title: msg`Happy Hanukkah!`,
    quotes: [
      msg`Eight nights of light, and Ferret always knows where the candles are.`,
      msg`Wishing you warm nights, bright lights and plenty of latkes.`,
    ],
  },
  {
    id: "kwanzaa",
    us: true,
    on: fixed(12, 26, 5),
    title: msg`Happy Kwanzaa!`,
    quotes: [
      msg`Celebrating family, community and culture, one candle at a time.`,
      msg`Wishing you and yours a joyful Kwanzaa.`,
    ],
  },
];

/** Both clock changes share one picture. */
const PICTURE: Record<string, string> = { "clocks-spring": "clocks", "clocks-fall": "clocks" };

/** US time zones (the 50 states and the territories). */
const US_ZONES = new Set(
  ("America/New_York America/Detroit America/Kentucky/Louisville America/Kentucky/Monticello America/Indiana/Indianapolis " +
    "America/Indiana/Vincennes America/Indiana/Winamac America/Indiana/Marengo America/Indiana/Petersburg America/Indiana/Vevay " +
    "America/Indiana/Tell_City America/Indiana/Knox America/Chicago America/Menominee America/North_Dakota/Center " +
    "America/North_Dakota/New_Salem America/North_Dakota/Beulah America/Denver America/Boise America/Phoenix America/Los_Angeles " +
    "America/Anchorage America/Juneau America/Sitka America/Metlakatla America/Yakutat America/Nome America/Adak Pacific/Honolulu " +
    "America/Puerto_Rico America/St_Thomas Pacific/Guam Pacific/Saipan Pacific/Pago_Pago US/Eastern US/Central US/Mountain " +
    "US/Pacific US/Alaska US/Hawaii US/Arizona").split(" "),
);

/** A household in the US: its time zone is one of the US's, or (no real zone: UTC) its money is dollars. */
export function inUnitedStates(h: { timeZone: string; currency: string }) {
  if (US_ZONES.has(h.timeZone)) return true;
  if (!h.timeZone || h.timeZone === "UTC" || h.timeZone.startsWith("Etc/")) return h.currency === "USD";
  return false;
}

/** Today's holiday, if any: with its picture and the key that dismissing it stores. `?holiday=<id>` in development. */
export function holidayOn(day: Date, inUs: boolean) {
  if (import.meta.env.DEV) {
    const asked = new URLSearchParams(location.search).get("holiday") ?? new URLSearchParams(location.hash.split("?")[1]).get("holiday");
    const h = asked && HOLIDAYS.find((x) => x.id === asked);
    if (h) return { holiday: h, key: `${h.id}:dev`, picture: pictureOf(PICTURE[h.id] ?? h.id) };
  }
  for (const h of HOLIDAYS) {
    if (h.us && !inUs) continue;
    const start = h.on(day);
    const picture = pictureOf(PICTURE[h.id] ?? h.id);
    if (start && picture) return { holiday: h, key: `${h.id}:${start}`, picture };
  }
  return null;
}

const DISMISSED = "ferret.holiday.dismissed";

export function isDismissed(key: string) {
  try {
    return localStorage.getItem(DISMISSED) === key;
  } catch {
    return false;
  }
}

export function dismiss(key: string) {
  try {
    localStorage.setItem(DISMISSED, key);
  } catch {
    // Private mode: it's back on the next visit.
  }
}
