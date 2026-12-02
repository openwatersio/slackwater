import { levelAt } from "@slackwater/engine";
import { describe, expect, it } from "vitest";
import type { TimelineEntry } from "../src/types.js";
import { LIVE_FRESH_MS, liveLevels } from "../src/utils/live.js";

const MIN = 60_000;
const T0 = Date.UTC(2026, 10, 30, 0, 0);

/** A semidiurnal sine at 10-minute steps, two days long. */
const timeline: TimelineEntry[] = Array.from({ length: 289 }, (_, i) => {
  const t = T0 + i * 10 * MIN;
  return {
    time: new Date(t),
    level: 2 + 1.5 * Math.sin(((t - T0) / (12.42 * 60 * MIN)) * 2 * Math.PI),
  };
});
const predicted = (t: number) => levelAt(timeline, new Date(t))!;

/** Readings every `step` minutes from `from` to `to` minutes after T0, `gap(t)` above the prediction. */
function readings(from: number, to: number, gap: (t: number, i: number) => number, step = 5) {
  const out: TimelineEntry[] = [];
  for (let m = from, i = 0; m <= to; m += step, i++) {
    const t = T0 + m * MIN;
    out.push({ time: new Date(t), level: predicted(t) + gap(t, i) });
  }
  return out;
}

describe("liveLevels", () => {
  it("keeps a constant offset through smoothing", () => {
    const live = liveLevels(
      readings(600, 960, () => 0.4),
      timeline,
    )!;
    for (const m of [600, 780, 960]) {
      const t = T0 + m * MIN;
      expect(live.gapAt(t)).toBeCloseTo(0.4, 9);
      expect(live.levelAt(t)).toBeCloseTo(predicted(t) + 0.4, 9);
    }
  });

  it("removes jitter", () => {
    const live = liveLevels(
      readings(600, 960, (_t, i) => 0.4 + (i % 2 ? 0.05 : -0.05)),
      timeline,
    )!;
    for (let m = 600; m <= 960; m += 5) {
      expect(Math.abs(live.gapAt(T0 + m * MIN)! - 0.4)).toBeLessThan(0.02);
    }
  });

  it("holds for twenty minutes past the newest reading", () => {
    const live = liveLevels(
      readings(600, 960, () => 0.4),
      timeline,
    )!;
    const newest = T0 + 960 * MIN;
    expect(live.gapAt(newest + 19 * MIN)).toBe(live.gapAt(newest));
    expect(live.gapAt(newest + 21 * MIN)).toBeUndefined();
    expect(live.stretches).toEqual([{ from: T0 + 600 * MIN, newest, to: newest + LIVE_FRESH_MS }]);
  });

  it("never reads past now", () => {
    const newest = T0 + 960 * MIN;
    const now = newest + 5 * MIN;
    const live = liveLevels(
      readings(600, 960, () => 0.4),
      timeline,
      now,
    )!;
    expect(live.stretches[0].to).toBe(now);
    expect(live.gapAt(now)).toBeCloseTo(0.4, 9);
    expect(live.gapAt(now + 1)).toBeUndefined();
  });

  it("ignores readings stamped after now", () => {
    const now = T0 + 900 * MIN;
    const live = liveLevels(
      readings(600, 960, () => 0.4),
      timeline,
      now,
    )!;
    expect(live.stretches[0].newest).toBe(now);
    expect(live.gapAt(now + MIN)).toBeUndefined();
  });

  it("splits the stretch at a hole and does not smooth across it", () => {
    const live = liveLevels(
      [...readings(600, 720, () => 0.2), ...readings(760, 960, () => 0.6)],
      timeline,
    )!;
    expect(live.stretches).toHaveLength(2);
    expect(live.gapAt(T0 + 720 * MIN)).toBeCloseTo(0.2, 2);
    expect(live.gapAt(T0 + 739 * MIN)).toBeCloseTo(0.2, 2);
    expect(live.gapAt(T0 + 745 * MIN)).toBeUndefined();
    expect(live.gapAt(T0 + 760 * MIN)).toBeCloseTo(0.6, 2);
  });

  it("reads coarse readings as one stretch", () => {
    const live = liveLevels(
      readings(300, 960, () => 0.4, 15),
      timeline,
    )!;
    expect(live.stretches).toHaveLength(1);
  });

  it("sorts and dedupes", () => {
    const clean = readings(600, 960, (t) => 0.3 + ((t / MIN) % 7) * 0.01);
    const messy = [...clean.slice(30), clean[10], ...clean.slice(0, 30)];
    const a = liveLevels(clean, timeline)!;
    const b = liveLevels(messy, timeline)!;
    expect(b.stretches).toEqual(a.stretches);
    for (let m = 600; m <= 960; m += 7) {
      expect(b.gapAt(T0 + m * MIN)).toBeCloseTo(a.gapAt(T0 + m * MIN)!, 12);
    }
  });

  it("ignores readings with no prediction beside them", () => {
    const early: TimelineEntry[] = [
      { time: new Date(T0 - 30 * MIN), level: 9 },
      { time: new Date(T0 - 20 * MIN), level: 9 },
    ];
    const live = liveLevels([...early, ...readings(600, 960, () => 0.4)], timeline)!;
    expect(live.stretches).toHaveLength(1);
    expect(live.stretches[0].from).toBe(T0 + 600 * MIN);
  });

  it("needs two readings", () => {
    expect(liveLevels(undefined, timeline)).toBeUndefined();
    expect(liveLevels([], timeline)).toBeUndefined();
    expect(
      liveLevels(
        readings(600, 600, () => 0.4),
        timeline,
      ),
    ).toBeUndefined();
  });

  it("reads below the prediction and below datum", () => {
    // The sine never rises above 3.5, so four below it is always under datum.
    const live = liveLevels(
      readings(600, 960, () => -4),
      timeline,
    )!;
    const t = T0 + 780 * MIN;
    expect(live.levelAt(t)).toBeCloseTo(predicted(t) - 4, 9);
    expect(live.levelAt(t)!).toBeLessThan(0);
  });
});
