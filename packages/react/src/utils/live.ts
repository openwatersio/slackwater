import { levelAt } from "@slackwater/engine";
import type { TimelineEntry } from "../types.js";

/** Half-width of the triangular window the gap from the prediction is smoothed over. A display choice, like `LIVE_FRESH_MS`: neither is fitted to gauge records. */
export const LIVE_SMOOTH_MS = 45 * 60_000;
/** How long past a reading a gauge still speaks for the water: past its newest, and across a hole between two. */
export const LIVE_FRESH_MS = 20 * 60_000;
/** Readings closer together than this are thinned to one; the smoothing window makes a denser feed no smoother. */
const LIVE_THIN_MS = 60_000;

/** One unbroken run of readings. */
export interface LiveStretch {
  from: number;
  /** The newest reading's time. */
  newest: number;
  /** The last moment the run speaks for: past `newest` by `LIVE_FRESH_MS`, or by the source's own reach for the run that holds the newest reading; never past now. */
  to: number;
  /** Each reading's time, oldest first: where the smoothed gap changes slope. */
  times: number[];
}

export interface LiveLevels {
  stretches: LiveStretch[];
  /** Live minus predicted at `t`, smoothed; undefined outside every stretch. */
  gapAt(t: number): number | undefined;
  /** The prediction plus `gapAt`; undefined outside every stretch. */
  levelAt(t: number): number | undefined;
}

interface Gap {
  t: number;
  gap: number;
}

/** The gap at each reading, averaged over its neighbors in the same run with triangular weights. */
function smooth(run: Gap[]): Gap[] {
  let first = 0;
  return run.map((p) => {
    // The window only moves forward, so each reading is weighed against its neighbors, not the whole run.
    while (p.t - run[first].t >= LIVE_SMOOTH_MS) first++;
    let weight = 0;
    let sum = 0;
    for (let i = first; i < run.length && run[i].t - p.t < LIVE_SMOOTH_MS; i++) {
      const k = 1 - Math.abs(run[i].t - p.t) / LIVE_SMOOTH_MS;
      weight += k;
      sum += k * run[i].gap;
    }
    return { t: p.t, gap: sum / weight };
  });
}

/** The index of the last item at or before `t`, or -1; `items` ascend by `key`. */
function lastAtOrBefore<T>(items: T[], t: number, key: (item: T) => number): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (key(items[mid]) <= t) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

/**
 * Gauge readings as the prediction plus a smoothed gap, readable at any moment
 * they cover. Undefined when no run has two readings. `reach` is how long past
 * its newest reading the gauge speaks for, where the source's readings arrive
 * too late for `LIVE_FRESH_MS`; anything but a positive, finite time means
 * `LIVE_FRESH_MS`.
 */
export function liveLevels(
  live: TimelineEntry[] | undefined,
  timeline: TimelineEntry[],
  now?: number,
  reach: number = LIVE_FRESH_MS,
): LiveLevels | undefined {
  const byTime = new Map<number, number>();
  for (const p of live ?? []) {
    // A feed straight from JSON carries strings and nulls where the type says Date and number.
    if (!(p.time instanceof Date) || typeof p.level !== "number") continue;
    const t = p.time.getTime();
    // A NaN time compares false both ways, so it is turned away by name.
    if (!Number.isFinite(t) || (now !== undefined && t > now)) continue;
    const gap = p.level - (levelAt(timeline, p.time) ?? NaN);
    // Of two readings at one instant the later in the list stands, as a correction would.
    if (Number.isFinite(gap)) byTime.set(t, gap);
  }
  const sorted = [...byTime].map(([t, gap]) => ({ t, gap })).sort((a, b) => a.t - b.t);

  // Holes are judged between the readings as they came, before any thinning could widen one.
  const whole: Gap[][] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0 || sorted[i].t - sorted[i - 1].t > LIVE_FRESH_MS) whole.push([]);
    whole[whole.length - 1].push(sorted[i]);
  }
  // The first reading in each minute, and always the newest, so a stretch ends when its gauge last spoke.
  const minute = (p: Gap) => Math.floor(p.t / LIVE_THIN_MS);
  const runs = whole.map((run) =>
    run.filter((p, i) => i === 0 || i === run.length - 1 || minute(p) !== minute(run[i - 1])),
  );
  // Smoothing the gap, not the level: the gap moves slowly, so the average doesn't lag the tide at the newest end.
  const smoothed = runs
    .filter((run) => run.length > 1)
    .map(smooth)
    .filter((run) => run.every((p) => Number.isFinite(p.gap)));
  if (!smoothed.length) return undefined;

  // A source whose readings arrive late says how long its gauge speaks for. Only the newest reading of all gets that:
  // a run ended by a hole has gone quiet, however slow the source.
  const tail = Number.isFinite(reach) && reach > 0 ? reach : LIVE_FRESH_MS;
  const stretches = smoothed.map((run): LiveStretch => {
    const newest = run[run.length - 1].t;
    // Judged by the newest reading kept, not by which run is last: a lone newest reading draws nothing, yet it ends the run before it.
    const speaks = newest === sorted[sorted.length - 1].t ? tail : LIVE_FRESH_MS;
    return {
      from: run[0].t,
      newest,
      to: Math.min(newest + speaks, now ?? Infinity),
      times: run.map((p) => p.t),
    };
  });

  const gapAt = (t: number) => {
    const s = lastAtOrBefore(stretches, t, (stretch) => stretch.from);
    if (s < 0 || t > stretches[s].to) return undefined;
    const run = smoothed[s];
    const i = lastAtOrBefore(run, t, (p) => p.t);
    const a = run[i];
    const b = run[i + 1];
    return b ? a.gap + ((b.gap - a.gap) * (t - a.t)) / (b.t - a.t) : a.gap;
  };

  return {
    stretches,
    gapAt,
    levelAt: (t) => {
      const gap = gapAt(t);
      const predicted = gap === undefined ? undefined : levelAt(timeline, new Date(t));
      return predicted === undefined ? undefined : predicted + gap!;
    },
  };
}

/**
 * The moments within `from` to `to` where a stretch's level changes slope: its
 * readings, the prediction's own samples between them, and its two ends. A line
 * or a scale drawn through these matches the level read at any moment between.
 */
export function liveTimes(
  stretch: LiveStretch,
  timeline: TimelineEntry[],
  from = -Infinity,
  to = Infinity,
): number[] {
  const first = Math.max(stretch.from, from);
  const last = Math.min(stretch.to, to);
  if (last < first) return [];
  const times = new Set([first, last]);
  for (const t of stretch.times) if (t > first && t < last) times.add(t);
  const start = lastAtOrBefore(timeline, first, (p) => p.time.getTime()) + 1;
  for (let i = start; i < timeline.length; i++) {
    const t = timeline[i].time.getTime();
    if (t >= last) break;
    times.add(t);
  }
  return [...times].sort((a, b) => a - b);
}
