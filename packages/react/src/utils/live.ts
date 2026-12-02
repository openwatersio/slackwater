import { levelAt } from "@slackwater/engine";
import type { TimelineEntry } from "../types.js";

/** Half-width of the triangular window the gap from the prediction is smoothed over. */
export const LIVE_SMOOTH_MS = 45 * 60_000;
/** How long past its newest reading a gauge still speaks for the water. */
export const LIVE_FRESH_MS = 20 * 60_000;
/** A hole wider than this many typical reading spacings ends a stretch, when that is longer than `LIVE_FRESH_MS`. */
const HOLE_SPACINGS = 2.5;

/** One unbroken run of readings. */
export interface LiveStretch {
  from: number;
  /** The newest reading's time. */
  newest: number;
  /** The last moment the run speaks for: `newest` plus `LIVE_FRESH_MS`, never past now. */
  to: number;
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

const median = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1];

/** The gap at each reading, averaged over its neighbors in the same run with triangular weights. */
function smooth(run: Gap[]): Gap[] {
  return run.map((p) => {
    let weight = 0;
    let sum = 0;
    for (const q of run) {
      const k = 1 - Math.abs(q.t - p.t) / LIVE_SMOOTH_MS;
      if (k <= 0) continue;
      weight += k;
      sum += k * q.gap;
    }
    return { t: p.t, gap: sum / weight };
  });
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
    if (now !== undefined && t > now) continue;
    const predicted = levelAt(timeline, p.time);
    if (predicted !== undefined && Number.isFinite(p.level)) byTime.set(t, p.level - predicted);
  }
  const gaps = [...byTime].map(([t, gap]) => ({ t, gap })).sort((a, b) => a.t - b.t);
  if (gaps.length < 2) return undefined;

  const spacings = gaps.slice(1).map((p, i) => p.t - gaps[i].t);
  const hole = Math.max(LIVE_FRESH_MS, HOLE_SPACINGS * median(spacings));
  const runs: Gap[][] = [[gaps[0]]];
  for (let i = 1; i < gaps.length; i++) {
    if (spacings[i - 1] > hole) runs.push([]);
    runs[runs.length - 1].push(gaps[i]);
  }
  // Smoothing the gap, not the level: the gap moves slowly, so the average doesn't lag the tide at the newest end.
  const smoothed = runs.filter((run) => run.length > 1).map(smooth);
  if (!smoothed.length) return undefined;

  const stretches = smoothed.map((run): LiveStretch => {
    const newest = run[run.length - 1].t;
    return { from: run[0].t, newest, to: Math.min(newest + LIVE_FRESH_MS, now ?? Infinity) };
  });

  const gapAt = (t: number) => {
    const s = stretches.findIndex((stretch) => t >= stretch.from && t <= stretch.to);
    if (s < 0) return undefined;
    const run = smoothed[s];
    const i = run.findIndex((p) => p.t >= t);
    if (i < 0) return run[run.length - 1].gap;
    if (i === 0) return run[0].gap;
    const a = run[i - 1];
    const b = run[i];
    return a.gap + ((b.gap - a.gap) * (t - a.t)) / (b.t - a.t);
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
