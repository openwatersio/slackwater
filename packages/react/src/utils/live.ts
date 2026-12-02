import { levelAt } from "@slackwater/engine";
import type { TimelineEntry } from "../types.js";

/** Half-width of the triangular window the gap from the prediction is smoothed over. */
export const LIVE_SMOOTH_MS = 45 * 60_000;
/** How long past its newest reading a gauge still speaks for the water. */
export const LIVE_FRESH_MS = 20 * 60_000;
/** A hole wider than this many of the spacings beside it ends a stretch, when that is longer than `LIVE_FRESH_MS`. */
const HOLE_SPACINGS = 2.5;

/** One unbroken run of readings. */
export interface LiveStretch {
  from: number;
  /** The newest reading's time. */
  newest: number;
  /** The last moment the run speaks for: `newest` plus `LIVE_FRESH_MS`, never past now. */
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
 * they cover. Undefined when no run has two readings.
 */
export function liveLevels(
  live: TimelineEntry[] | undefined,
  timeline: TimelineEntry[],
  now?: number,
): LiveLevels | undefined {
  const byTime = new Map<number, number>();
  for (const p of live ?? []) {
    const t = p.time.getTime();
    // A NaN time compares false both ways, so it is turned away by name.
    if (!Number.isFinite(t) || (now !== undefined && t > now)) continue;
    // A feed's missing height arrives as null, which arithmetic would read as a level of 0.
    if (typeof p.level !== "number") continue;
    const gap = p.level - (levelAt(timeline, p.time) ?? NaN);
    if (Number.isFinite(gap)) byTime.set(t, gap);
  }
  const gaps = [...byTime].map(([t, gap]) => ({ t, gap })).sort((a, b) => a.t - b.t);

  const spacing = (i: number) => (i > 0 && i < gaps.length ? gaps[i].t - gaps[i - 1].t : Infinity);
  /** The wider of two spacings, counting only those that exist; 0 when neither does. */
  const side = (a: number, b: number) =>
    Math.max(...[spacing(a), spacing(b)].filter(Number.isFinite), 0);
  const runs: Gap[][] = [];
  for (let i = 0; i < gaps.length; i++) {
    // Judged against the readings beside it, so a coarse stretch elsewhere doesn't excuse a hole in a fine one.
    // Each side counts its wider nearby spacing, so one off-beat reading doesn't cut a coarse run;
    // the finer side decides, so one stray reading doesn't bridge an outage.
    const sides = [side(i - 1, i - 2), side(i + 1, i + 2)].filter((s) => s > 0);
    const hole = Math.max(LIVE_FRESH_MS, HOLE_SPACINGS * (sides.length ? Math.min(...sides) : 0));
    if (i === 0 || spacing(i) > hole) runs.push([]);
    runs[runs.length - 1].push(gaps[i]);
  }
  // Smoothing the gap, not the level: the gap moves slowly, so the average doesn't lag the tide at the newest end.
  const smoothed = runs
    .filter((run) => run.length > 1)
    .map(smooth)
    .filter((run) => run.every((p) => Number.isFinite(p.gap)));
  if (!smoothed.length) return undefined;

  const stretches = smoothed.map((run): LiveStretch => {
    const newest = run[run.length - 1].t;
    return {
      from: run[0].t,
      newest,
      to: Math.min(newest + LIVE_FRESH_MS, now ?? Infinity),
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
