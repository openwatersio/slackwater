import { levelAt } from "@slackwater/engine";
import { describe, expect, it } from "vitest";
import type { TimelineEntry } from "../src/types.js";
import { LIVE_FRESH_MS, liveLevels, liveTimes } from "../src/utils/live.js";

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
    expect(live.stretches).toMatchObject([
      { from: T0 + 600 * MIN, newest, to: newest + LIVE_FRESH_MS },
    ]);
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

  it("weights neighbors by a triangle, checked by hand", () => {
    // Flat prediction; gaps 0, 1, 0 at 0, 15 and 30 minutes. A neighbor 15 minutes away weighs 2/3 and one 30 away 1/3:
    // the middle is 1 / (1 + 2/3 + 2/3) = 3/7, and each end is (2/3) / (1 + 2/3 + 1/3) = 1/3.
    const flat: TimelineEntry[] = [0, 60].map((m) => ({ time: new Date(T0 + m * MIN), level: 0 }));
    const live = liveLevels(
      [0, 15, 30].map((m, i) => ({ time: new Date(T0 + m * MIN), level: i === 1 ? 1 : 0 })),
      flat,
    )!;
    expect(live.gapAt(T0)).toBeCloseTo(1 / 3, 12);
    expect(live.gapAt(T0 + 15 * MIN)).toBeCloseTo(3 / 7, 12);
    expect(live.gapAt(T0 + 30 * MIN)).toBeCloseTo(1 / 3, 12);
  });

  it("keeps a hole in fine readings when older, coarser readings are added", () => {
    const recent = [...readings(1200, 1500, () => 0.4), ...readings(1530, 1800, () => 0.4)];
    const older = readings(300, 1185, () => 0.4, 15);
    const inHole = T0 + 1525 * MIN;
    expect(liveLevels(recent, timeline)!.gapAt(inHole)).toBeUndefined();
    expect(liveLevels([...older, ...recent], timeline)!.gapAt(inHole)).toBeUndefined();
  });

  it("drops a reading with an unreadable time and keeps its neighbors", () => {
    const good = readings(600, 960, () => 0.4);
    const live = liveLevels(
      [...good.slice(0, 20), { time: new Date("nonsense"), level: 9 }, ...good.slice(20)],
      timeline,
    )!;
    expect(live.gapAt(T0 + 780 * MIN)).toBeCloseTo(0.4, 9);
    expect(live.stretches).toHaveLength(1);
  });

  it("falls back to the prediction for a run too large to average", () => {
    const good = readings(600, 960, () => 0.4);
    good[10] = { time: good[10].time, level: Number.MAX_VALUE };
    good[11] = { time: good[11].time, level: Number.MAX_VALUE };
    expect(liveLevels(good, timeline)).toBeUndefined();
  });

  it("lists the moments a stretch changes slope, for drawing and fitting", () => {
    const live = liveLevels(
      readings(600, 630, () => 0.4),
      timeline,
      T0 + 632 * MIN,
    )!;
    const [stretch] = live.stretches;
    // Its readings, the prediction's own samples between them, and its two ends.
    expect(liveTimes(stretch, timeline)).toEqual(
      [600, 605, 610, 615, 620, 625, 630, 632].map((m) => T0 + m * MIN),
    );
  });

  it("leaves out a missing height instead of reading it as zero", () => {
    const good = readings(600, 960, () => 0.4);
    const missing = { time: good[20].time, level: null as unknown as number };
    const live = liveLevels([...good.slice(0, 20), missing, ...good.slice(21)], timeline)!;
    expect(live.gapAt(good[20].time.getTime())).toBeCloseTo(0.4, 9);
  });

  it("does not let one stray reading bridge an outage", () => {
    // Five-minute readings to minute 900, one reading an hour on, then five-minute readings from minute 1080.
    const live = liveLevels(
      [
        ...readings(600, 900, () => 0.4),
        ...readings(960, 960, () => 0.4),
        ...readings(1080, 1300, () => 0.4),
      ],
      timeline,
    )!;
    expect(live.stretches.map((s) => [s.from, s.newest])).toEqual([
      [T0 + 600 * MIN, T0 + 900 * MIN],
      [T0 + 1080 * MIN, T0 + 1300 * MIN],
    ]);
  });

  it("does not join coarse readings to fine ones across a long hole", () => {
    const live = liveLevels(
      [...readings(600, 720, () => 0.4, 60), ...readings(840, 1000, () => 0.4)],
      timeline,
    )!;
    expect(live.gapAt(T0 + 800 * MIN)).toBeUndefined();
    // The hourly readings are each alone; only the fine run is a stretch.
    expect(live.stretches.map((stretch) => stretch.from)).toEqual([T0 + 840 * MIN]);
  });

  it("breaks at every hole longer than the gauge stays fresh, whatever the readings around it", () => {
    // Hourly readings are each alone, so none of them is a stretch.
    expect(
      liveLevels(
        readings(300, 900, () => 0.4, 60),
        timeline,
      ),
    ).toBeUndefined();
    // An outage after an earlier outage is still an outage.
    const live = liveLevels(
      [0, 5, 10, 15, 20, 80, 85, 145].map((m) => {
        const t = T0 + 600 * MIN + m * MIN;
        return { time: new Date(t), level: predicted(t) + 0.4 };
      }),
      timeline,
    )!;
    expect(live.gapAt(T0 + 715 * MIN)).toBeUndefined();
  });

  it("leaves out a reading whose time isn't a Date instead of throwing", () => {
    const good = readings(600, 960, () => 0.4);
    const odd = [
      { time: "2026-11-30T10:00:00Z" as unknown as Date, level: 5 },
      { time: null as unknown as Date, level: 5 },
    ];
    const live = liveLevels([...odd, ...good], timeline)!;
    expect(live.stretches).toHaveLength(1);
    expect(live.gapAt(T0 + 780 * MIN)).toBeCloseTo(0.4, 9);
  });

  it("keeps one reading a minute from a denser feed", () => {
    const dense: TimelineEntry[] = Array.from({ length: 3600 }, (_, i) => {
      const t = T0 + 600 * MIN + i * 1000;
      return { time: new Date(t), level: predicted(t) + 0.4 };
    });
    const [stretch] = liveLevels(dense, timeline)!.stretches;
    // One a minute, and the newest reading itself, so the stretch ends when the gauge last spoke.
    expect(stretch.times).toHaveLength(61);
    expect(stretch.newest).toBe(T0 + 600 * MIN + 3599 * 1000);
  });

  it("judges a hole by the readings themselves, not by the ones kept after thinning", () => {
    // 19 min 50 s from the second reading to the third: within reach, though the second is thinned away.
    const at = (m: number, sec: number) => {
      const t = T0 + 600 * MIN + m * MIN + sec * 1000;
      return { time: new Date(t), level: predicted(t) + 0.4 };
    };
    const live = liveLevels([at(0, 0), at(0, 40), at(20, 30)], timeline)!;
    expect(live.stretches).toHaveLength(1);
    expect(live.stretches[0].newest).toBe(at(20, 30).time.getTime());
  });

  it("holds the newest gap for as long as its source says the gauge speaks for", () => {
    const newest = T0 + 960 * MIN;
    const late = liveLevels(
      readings(600, 960, () => 0.4),
      timeline,
      undefined,
      45 * MIN,
    )!;
    expect(late.gapAt(newest + 44 * MIN)).toBeCloseTo(0.4, 9);
    expect(late.gapAt(newest + 46 * MIN)).toBeUndefined();
    expect(late.stretches[0].to).toBe(newest + 45 * MIN);
    // Never past now, however long the reach.
    expect(
      liveLevels(
        readings(600, 960, () => 0.4),
        timeline,
        newest + 30 * MIN,
        45 * MIN,
      )!.stretches[0].to,
    ).toBe(newest + 30 * MIN);
  });

  it("gives the longer reach to the newest reading only, never to a stretch ended by a hole", () => {
    const live = liveLevels(
      [...readings(600, 720, () => 0.2), ...readings(760, 960, () => 0.6)],
      timeline,
      undefined,
      45 * MIN,
    )!;
    expect(live.stretches).toHaveLength(2);
    // The first stretch still stops twenty minutes past its last reading, short of the next one.
    expect(live.stretches[0].to).toBe(T0 + 720 * MIN + LIVE_FRESH_MS);
    expect(live.gapAt(T0 + 745 * MIN)).toBeUndefined();
    expect(live.stretches[1].to).toBe(T0 + 960 * MIN + 45 * MIN);
  });

  it("ignores a reach that is not a positive length of time", () => {
    const newest = T0 + 960 * MIN;
    for (const reach of [0, -5 * MIN, NaN, Infinity]) {
      expect(
        liveLevels(
          readings(600, 960, () => 0.4),
          timeline,
          undefined,
          reach,
        )!.stretches[0].to,
      ).toBe(newest + LIVE_FRESH_MS);
    }
  });

  it("gives no longer reach to an older run when the newest reading stands alone after a hole", () => {
    // Readings to minute 720, a forty-minute hole, then one reading: too few to draw, but proof the older run has ended.
    const alone = readings(760, 760, () => 0.6);
    const live = liveLevels(
      [...readings(600, 720, () => 0.2), ...alone],
      timeline,
      undefined,
      45 * MIN,
    )!;
    expect(live.stretches).toHaveLength(1);
    expect(live.stretches[0].to).toBe(T0 + 720 * MIN + LIVE_FRESH_MS);
    expect(live.gapAt(T0 + 745 * MIN)).toBeUndefined();
    expect(live.gapAt(T0 + 765 * MIN)).toBeUndefined();
  });
});
