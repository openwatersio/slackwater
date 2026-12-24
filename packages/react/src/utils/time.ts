import { label } from "./labels.js";
import {
  DEFAULT_SUPPORTED_END,
  DEFAULT_SUPPORTED_START,
  sunEvents,
  sunTransits,
} from "@openwaters/almanac";

const HOUR = 3_600_000;

/** One formatter per zone: building one costs far more than using it, and every day boundary asks several times. */
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

function parts(time: number, timeZone: string) {
  const p = formatter(timeZone).formatToParts(time);
  const get = (type: string) => Number(p.find((x) => x.type === type)!.value);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/**
 * A moment the tiles and outlook can read, or undefined for none, for a
 * value outside Almanac's supported interval or a malformed value.
 */
export function readableMoment(time: number | undefined): number | undefined {
  return time !== undefined && time >= DEFAULT_SUPPORTED_START && time < DEFAULT_SUPPORTED_END
    ? time
    : undefined;
}

/** The zone's offset from UTC at `time`, in ms. */
function offset(time: number, timeZone: string): number {
  const p = parts(time, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - (time - (time % 1000));
}

/** The station-local date containing `time`, as UTC midnight of that date. */
function localDate(time: number, timeZone: string): number {
  const p = parts(time, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day);
}

/**
 * The first instant of the station-local civil day containing `time`:
 * midnight, or the DST change itself where clocks skip midnight.
 */
export function startOfDay(time: number, timeZone: string): number {
  const date = localDate(time, timeZone);
  // Resolve twice so a DST change between the guess and midnight settles.
  const guess = date - offset(date, timeZone);
  const midnight = date - offset(guess, timeZone);
  if (localDate(midnight, timeZone) === date && localDate(midnight - 1000, timeZone) < date) {
    return midnight;
  }
  // Midnight is in a DST gap, so find the first second carrying this date. Local
  // dates never decrease, and offsets stay within -12 h and +14 h of UTC.
  let before = date - 15 * HOUR;
  let on = date + 12 * HOUR;
  while (on - before > 1000) {
    const mid = before + Math.floor((on - before) / 2000) * 1000;
    if (localDate(mid, timeZone) < date) before = mid;
    else on = mid;
  }
  return on;
}

/** The start of the station-local day after the one containing `time` (23 or 25 h on DST days). */
export function nextDay(time: number, timeZone: string): number {
  // No civil day is longer than 25 h, so 26 h on always lands in a later day.
  return startOfDay(startOfDay(time, timeZone) + 26 * HOUR, timeZone);
}

/** The app's chart clock, in the reader's locale and the station's zone: "4:22 PM". */
export function chartTime(time: number, timeZone: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, hour: "numeric", minute: "2-digit" }).format(
    time,
  );
}

/**
 * The lead's date and time: "Sep 20 · 4:22 PM". A figure space pads a
 * one-digit hour so the centered clock doesn't shift crossing 9:59 to 10:00.
 */
export function leadTime(time: number, timeZone: string, locale?: string): string {
  const clock = chartTime(time, timeZone, locale);
  const padded = /^\d\D/.test(clock) ? "\u2007" + clock : clock;
  return `${shortDate(time, timeZone, locale)} · ${padded}`;
}

/** "Today", "Tomorrow", "Yesterday", or the short weekday, which is all a render without `now` says. */
export function dayLabel(
  dayStart: number,
  now: number | undefined,
  timeZone: string,
  locale?: string,
): string {
  const days =
    now === undefined
      ? undefined
      : Math.round((dayStart - startOfDay(now, timeZone)) / (24 * HOUR));
  if (days === 0) return label("Today", locale);
  if (days === 1) return label("Tomorrow", locale);
  if (days === -1) return label("Yesterday", locale);
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: "short" }).format(dayStart);
}

export function shortDate(time: number, timeZone: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, month: "short", day: "numeric" }).format(time);
}

/** The date, clock, and zone a screen reader hears: "Oct 14, 4:22 PM PDT". */
export function spokenTime(time: number, timeZone: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(time);
}

/** Station-local noon of the civil day starting at `dayStart`, which is 11 or 13 h in on DST days. */
export function localNoon(dayStart: number, timeZone: string): number {
  return localDate(dayStart, timeZone) + 12 * HOUR - offset(dayStart + 12 * HOUR, timeZone);
}

export interface Day {
  start: number;
  end: number;
  sunrise?: number;
  sunset?: number;
}

/** The civil days overlapping [start, end), each with its sunrise and sunset when the sun has them. */
export function days(
  start: number,
  end: number,
  timeZone: string,
  latitude: number,
  longitude: number,
): Day[] {
  const observer = { latitudeDeg: latitude, longitudeDeg: longitude };
  const result: Day[] = [];
  for (let d = startOfDay(start, timeZone); d < end; d = nextDay(d, timeZone)) {
    const e = nextDay(d, timeZone);
    const from = Math.max(d, DEFAULT_SUPPORTED_START);
    const to = Math.min(e, DEFAULT_SUPPORTED_END);
    const events = from < to ? sunEvents(new Date(from), new Date(to), observer) : [];
    result.push({
      start: d,
      end: e,
      sunrise: events.find((event) => event.kind === "rise")?.time.getTime(),
      sunset: events.find((event) => event.kind === "set")?.time.getTime(),
    });
  }
  return result;
}

export interface Band {
  from: number;
  to: number;
  night: boolean;
}

/** Daylight from each sunrise to the sunset that follows it, and night from each sunset to the next sunrise. */
export function sunBands(list: Day[]): Band[] {
  const events = list
    .flatMap((d) => [
      ...(d.sunrise === undefined ? [] : [{ time: d.sunrise, rise: true }]),
      ...(d.sunset === undefined ? [] : [{ time: d.sunset, rise: false }]),
    ])
    .sort((a, b) => a.time - b.time);
  return events.flatMap((a, i) => {
    const b = events[i + 1];
    return b && b.rise !== a.rise ? [{ from: a.time, to: b.time, night: !a.rise }] : [];
  });
}

/** Where a day's name centers: the middle of the daylight that begins that day, else local noon. */
export function dayAnchor(day: Day, bands: Band[], timeZone: string): number {
  const light = bands.find((b) => !b.night && b.from === day.sunrise);
  return light ? (light.from + light.to) / 2 : localNoon(day.start, timeZone);
}

/** The station-local civil date of `time` as "YYYY-MM-DD", the value a date input holds. */
export function dateKey(time: number, timeZone: string): string {
  const p = parts(time, timeZone);
  return [p.year, p.month, p.day].map((n, i) => String(n).padStart(i ? 2 : 4, "0")).join("-");
}

/** The first instant of the station-local civil date "YYYY-MM-DD". */
export function dayStartOf(date: string, timeZone: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const target = Date.UTC(y, m - 1, d);
  // Midday UTC lands on the date or a neighbor; one step of the difference corrects it.
  const guess = target + 12 * HOUR;
  return startOfDay(guess + (target - localDate(guess, timeZone)), timeZone);
}

/** The start of the station-local day `n` days after the one starting at `dayStart`, or before it for a negative `n`. */
export function addDays(dayStart: number, n: number, timeZone: string): number {
  let d = dayStart;
  for (let i = 0; i < n; i++) d = nextDay(d, timeZone);
  for (let i = 0; i > n; i--) d = startOfDay(d - 1, timeZone);
  return d;
}

/** The week bar's range: "Aug 11 – 17", with years only when it leaves this year. */
export function weekLabel(anchor: number, now: number, timeZone: string, locale?: string): string {
  const last = addDays(anchor, 6, timeZone);
  const year = (t: number) => parts(t, timeZone).year;
  const sameYear = year(anchor) === year(last) && year(anchor) === year(now);
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    month: "short",
    day: "numeric",
    ...(!sameYear && { year: "numeric" }),
  }).formatRange(anchor, last);
}

/** When the sun crosses the meridian on the day starting at `dayStart`. */
export function solarNoon(
  dayStart: number,
  latitude: number,
  longitude: number,
): number | undefined {
  const start = Math.max(dayStart, DEFAULT_SUPPORTED_START);
  const end = Math.min(dayStart + 26 * HOUR, DEFAULT_SUPPORTED_END);
  if (start >= end) return undefined;
  return sunTransits(new Date(start), new Date(end), {
    latitudeDeg: latitude,
    longitudeDeg: longitude,
  })
    .find((event) => event.kind === "upper")
    ?.time.getTime();
}
