import { describe, expect, test } from "vitest";
import {
  COMPASS_POINTS,
  SPOKEN_COMPASS_POINTS,
  compass16,
  compassIndex,
  maxSpeeds,
  readCurrent,
  currentWindows,
  slackRuns,
  slackWindowAround,
  speedAt,
  vectorAt,
  type CurrentEvent,
} from "../../src/index.js";

const H = 3_600_000;
const t0 = Date.UTC(2026, 9, 10);
// One sine cycle per 12 h at 3 kn, sampled every 10 minutes for a day.
const timeline = Array.from({ length: 145 }, (_, i) => ({
  time: new Date(t0 + i * 600_000),
  speed: 3 * Math.sin((2 * Math.PI * i) / 72),
}));
const events: CurrentEvent[] = [
  { time: new Date(t0 + 3 * H), speed: 3, kind: "maxFlood", direction: 45 },
  { time: new Date(t0 + 6 * H), speed: 0, kind: "slack" },
  { time: new Date(t0 + 9 * H), speed: -3, kind: "maxEbb", direction: 225 },
];
const slackAt = (t: number): CurrentEvent => ({ time: new Date(t), speed: 0, kind: "slack" });
const M = 60_000;
/** Ten-minute samples from t0 with the given speeds. */
const series = (speeds: number[]) =>
  speeds.map((speed, i) => ({ time: new Date(t0 + i * 10 * M), speed }));

test("uses a nonreciprocal published ebb bearing when vector data is unavailable", () => {
  const reading = readCurrent(new Date(t0 + 8 * H), timeline, events, { flood: 45, ebb: 200 })!;
  expect(reading.direction).toBe(200);
  expect(SPOKEN_COMPASS_POINTS[compassIndex(reading.direction!)]).toBe("south-southwest");
});

describe("vector readings", () => {
  const point = (h: number, speed: number, magnitude: number, direction?: number) => ({
    time: new Date(t0 + h * H),
    speed,
    magnitude,
    ...(direction !== undefined && { direction }),
  });
  test("keeps crossflow and its set at a flood/ebb zero", () => {
    const tl = [point(0, 0, 2, 90), point(1, -1, 2, 120)];
    const reading = readCurrent(new Date(t0), tl, [slackAt(t0)], { flood: 0, ebb: 180 })!;
    expect(reading).toMatchObject({ state: "Flooding", speed: 0, magnitude: 2, direction: 90 });
  });
  test("unknown vector direction does not invent slack or a comfort window", () => {
    const tl = [
      { ...point(0, -1, 1), magnitudeIsKnown: true },
      { ...point(1, 1, 1), magnitudeIsKnown: true },
    ];
    const slack = slackAt(t0 + H / 2);
    const reading = readCurrent(slack.time, tl, [slack], { flood: 45, ebb: 225 })!;
    expect(reading.state).not.toBe("Slack");
    expect(reading.magnitude).toBe(1);
    expect(reading).not.toHaveProperty("direction");
    expect(currentWindows(tl, [slack], 0.5)).toEqual([]);
  });
  test("measured low speed with an unknown bearing still forms a window", () => {
    const tl = [
      { ...point(0, -0.2, 0.3), magnitudeIsKnown: true },
      { ...point(1, 0.2, 0.4), magnitudeIsKnown: true },
    ];
    const windows = currentWindows(tl, [slackAt(t0 + H / 2)], 0.5);
    expect(windows).toHaveLength(1);
    expect(windows[0].slackTimes).toEqual([]);
  });
  test("mixed scalar and unknown vector do not invent slack", () => {
    const tl = [
      { time: new Date(t0), speed: -1 },
      { ...point(1, 1, 1), magnitudeIsKnown: true },
    ];
    const slack = slackAt(t0 + H / 2);
    const reading = readCurrent(slack.time, tl, [slack], { flood: 45, ebb: 225 })!;
    expect(reading.state).not.toBe("Slack");
    expect(reading.magnitude).toBe(1);
    expect(reading).not.toHaveProperty("direction");
    expect(currentWindows(tl, [slack], 0.5)).toEqual([]);
  });
  test("unknown vectors reject slack just outside the timeline", () => {
    const tl = [
      { ...point(0, 1, 1), magnitudeIsKnown: true },
      { ...point(1, 1, 1), magnitudeIsKnown: true },
    ];
    for (const [time, event] of [
      [new Date(t0), slackAt(t0 - 500)],
      [new Date(t0 + H), slackAt(t0 + H + 500)],
    ] as const) {
      expect(readCurrent(time, tl, [event], {})?.state).not.toBe("Slack");
    }
  });
  test("slack at a zero endpoint ignores a rotary sample before it", () => {
    const tl = [point(0, 0.5, 1, 90), point(1, 0, 0)];
    expect(readCurrent(new Date(t0 + H), tl, [slackAt(t0 + H + 500)], {})?.state).toBe("Slack");
  });
  test("independently measured vectors retain known bearings through reversal", () => {
    const tl = [
      { ...point(0, -1, 1, 200), magnitudeIsKnown: true },
      { ...point(1, 1, 1, 45), magnitudeIsKnown: true },
    ];
    const slack = slackAt(t0 + H / 2);
    const reading = readCurrent(slack.time, tl, [slack], {})!;
    expect(reading.state).not.toBe("Slack");
    expect(reading.magnitude).toBeGreaterThan(0.2);
  });
  test("a distant unknown bearing preserves scalar extrema and slack", () => {
    const tl = [
      { time: new Date(t0), speed: 1 },
      { time: new Date(t0 + H), speed: 1 },
      { time: new Date(t0 + 2 * H), speed: -1 },
      { ...point(4, 1, 1), magnitudeIsKnown: true },
    ];
    const minimum = { time: new Date(t0 + H / 2), speed: 0.2, kind: "minFlood" as const };
    const slack = slackAt(t0 + 1.6 * H);
    expect(readCurrent(slack.time, tl, [slack], {})?.state).toBe("Slack");
    const windows = currentWindows(tl, [minimum, slack], 0.5);
    expect(windows.some((w) => w.start <= minimum.time && minimum.time <= w.end)).toBe(true);
    expect(windows.some((w) => w.slackTimes.includes(slack.time))).toBe(true);
  });
  test("interpolates vectors through north rather than turning south", () => {
    const reading = readCurrent(
      new Date(t0 + H / 2),
      [point(0, 1, 1, 350), point(1, 1, 1, 10)],
      [],
      {},
    )!;
    expect(reading.magnitude).toBeCloseTo(0.984807753);
    expect(reading.direction).toBeCloseTo(0);
  });
  test("opposite vectors cancel without inventing a set", () => {
    const reading = readCurrent(
      new Date(t0 + H / 2),
      [point(0, 1, 1, 90), point(1, -1, 1, 270)],
      [],
      {},
    )!;
    expect(reading.magnitude).toBeCloseTo(0);
    expect(reading).not.toHaveProperty("direction");
  });
  test("interpolates from a zero vector with no bearing", () => {
    const tl = [point(0, 0, 0), point(1, 1, 1, 90)];
    expect(readCurrent(new Date(t0), tl, [], {})).toMatchObject({ magnitude: 0 });
    expect(readCurrent(new Date(t0), tl, [], {})).not.toHaveProperty("direction");
    expect(readCurrent(new Date(t0 + H / 2), tl, [], {})).toMatchObject({
      magnitude: 0.5,
      direction: 90,
    });
  });
  test("interpolates toward a zero vector with no bearing", () => {
    const tl = [point(0, 1, 2, 90), point(1, 0, 0)];
    expect(readCurrent(new Date(t0 + H / 2), tl, [], {})).toMatchObject({
      speed: 0.5,
      magnitude: 1,
      direction: 90,
    });
    expect(readCurrent(new Date(t0 + H), tl, [], {})).not.toHaveProperty("direction");
  });
  test("preserves speed without a known set, including a known endpoint beside an unknown one", () => {
    const tl = [point(0, 1, 2, 90), point(1, 1, 3)];
    expect(readCurrent(new Date(t0), tl, [], {})).toMatchObject({ magnitude: 2, direction: 90 });
    expect(readCurrent(new Date(t0 + H / 2), tl, [], {})).toMatchObject({ magnitude: 2.5 });
    expect(readCurrent(new Date(t0 + H / 2), tl, [], {})).not.toHaveProperty("direction");
    expect(readCurrent(new Date(t0 + H), tl, [], {})).not.toHaveProperty("direction");
  });
  test.each([1, -1])(
    "keeps scalar phase bearings through a nonreciprocal reversal, direction %s",
    (sign) => {
      const tl =
        sign > 0
          ? [point(0, 0.3, 0.3, 45), point(1, -0.3, 0.3, 200)]
          : [point(0, -0.3, 0.3, 200), point(1, 0.3, 0.3, 45)];
      const zero = readCurrent(new Date(t0 + H / 2), tl, [], { flood: 45, ebb: 200 })!;
      expect(zero.magnitude).toBe(0);
      expect(zero).not.toHaveProperty("direction");
      const before = readCurrent(new Date(t0 + H * 0.4), tl, [], { flood: 45, ebb: 200 })!;
      expect(before.magnitude).toBeCloseTo(0.06);
      expect(before.direction).toBe(sign > 0 ? 45 : 200);
      const after = readCurrent(new Date(t0 + H * 0.6), tl, [], { flood: 45, ebb: 200 })!;
      expect(after.magnitude).toBeCloseTo(0.06);
      expect(after.direction).toBe(sign > 0 ? 200 : 45);
    },
  );

  test("falls back to absolute signed speed for older sources", () => {
    expect(
      readCurrent(new Date(t0 + 8 * H), timeline, events, { ebb: 200 })?.magnitude,
    ).toBeCloseTo(2.598076211353316);
    const zero = readCurrent(new Date(t0 + 6 * H), timeline, events, { flood: 45, ebb: 225 })!;
    expect(zero.magnitude).toBeCloseTo(0);
    expect(zero).not.toHaveProperty("direction");
  });

  test("vectorAt is the reading's vector and undefined outside the series", () => {
    const tl = [point(0, 1, 1, 350), point(1, 1, 1, 10)];
    expect(vectorAt(tl, new Date(t0 + H / 2), {})).toEqual({
      magnitude: expect.closeTo(0.984807753),
      direction: expect.closeTo(0),
    });
    expect(vectorAt(tl, new Date(t0 - 1), {})).toBeUndefined();
    expect(vectorAt(tl, new Date(t0 + H + 1), {})).toBeUndefined();
    expect(vectorAt([], new Date(t0), {})).toBeUndefined();
  });
});

test("compass16", () => {
  expect(compass16(0)).toBe("N");
  expect(compass16(349)).toBe("N");
  expect(compass16(22.5)).toBe("NNE");
  expect(compass16(225)).toBe("SW");
  expect(compass16(-90)).toBe("W");
});

test("spoken compass points pair with the abbreviations", () => {
  expect(SPOKEN_COMPASS_POINTS[compassIndex(22.5)]).toBe("north-northeast");
  expect(COMPASS_POINTS).toHaveLength(16);
});

describe("speedAt", () => {
  test("interpolates and is undefined outside the series", () => {
    expect(speedAt(timeline, new Date(t0 + 300_000))).toBeCloseTo(
      (timeline[0].speed + timeline[1].speed) / 2,
    );
    expect(speedAt(timeline, new Date(t0 - 1))).toBeUndefined();
    expect(speedAt([], new Date(t0))).toBeUndefined();
  });
  test("handles duplicate samples", () => {
    const flat = [timeline[0], timeline[0]];
    expect(speedAt(flat, new Date(t0))).toBe(timeline[0].speed);
  });
});

describe("slackWindowAround", () => {
  test("extends to the interpolated band crossings either side", () => {
    const w = slackWindowAround(timeline, new Date(t0 + 6 * H), 0.5)!;
    // |3 sin θ| ≤ 0.5 within asin(1/6) of the reversal: about 19 minutes each side.
    const half = (Math.asin(1 / 6) / (2 * Math.PI)) * 12 * H;
    expect((t0 + 6 * H - w.start.getTime()) / M).toBeCloseTo(half / M, 0);
    expect((w.end.getTime() - t0 - 6 * H) / M).toBeCloseTo(half / M, 0);
  });
  test.each([-1, 1])(
    "a signed band crossing across a reversal matches iOS, direction %s",
    (direction) => {
      const tl = series([-1, 0.1, 1].map((v) => v * direction));
      const w = slackWindowAround(tl, new Date(t0 + 545_450), 0.15)!;
      expect((w.start.getTime() - t0) / 1000).toBeCloseTo(463.64, 1);
      expect((w.end.getTime() - t0) / 1000).toBeCloseTo(633.33, 1);
    },
  );
  test("a reversal between two out-of-band samples still has a window where the segment crosses the band", () => {
    const w = slackWindowAround(series([2, 1, -1, -2]), new Date(t0 + 15 * M), 0.5)!;
    expect(w.start.getTime()).toBe(t0 + 12.5 * M);
    expect(w.end.getTime()).toBe(t0 + 17.5 * M);
  });
  test("the reversal can land on the later bracketing sample's side", () => {
    const w = slackWindowAround(series([2, 1, 0.25, -1, -2]), new Date(t0 + 22 * M), 0.5)!;
    expect(w.start.getTime()).toBe(t0 + 10 * M + (10 * M * 0.5) / 0.75);
    expect(w.end.getTime()).toBe(t0 + 26 * M);
  });
  test("a window widens to hold its slack", () => {
    const w = slackWindowAround(series([2, 1, -3, -4]), new Date(t0 + 19 * M), 0.5)!;
    expect(w.start.getTime()).toBe(t0 + 11.25 * M);
    expect(w.end.getTime()).toBe(t0 + 19 * M);
    // One in-band sample, with the slack beyond its crossing toward the fast side.
    const g = slackWindowAround(series([0.3, -3]), new Date(t0 + 6 * M), 0.5)!;
    expect(g.end.getTime()).toBe(t0 + 6 * M);
  });
  test("clamps to the series", () => {
    const w = slackWindowAround(series([0.2, -0.3]), new Date(t0 + 4 * M), 0.5)!;
    expect(w).toEqual({ start: new Date(t0), end: new Date(t0 + 10 * M) });
  });
  test("none outside the series or without a band or a reversal", () => {
    expect(slackWindowAround(series([2, 1]), new Date(t0 - 1), 0.5)).toBeUndefined();
    expect(slackWindowAround([], new Date(t0), 0.5)).toBeUndefined();
    expect(slackWindowAround(series([2, 1, 2]), new Date(t0 + 5 * M), 0.5)).toBeUndefined();
    expect(slackWindowAround(series([2, 1]), new Date(t0 + 10 * M), 0.5)).toBeUndefined();
  });
  test("a threshold at or below zero has no window and zero-width runs", () => {
    expect(slackWindowAround(timeline, events[1].time, 0)).toBeUndefined();
    expect(slackWindowAround(timeline, events[1].time, -1)).toBeUndefined();
    expect(slackRuns(timeline, events, 0)).toEqual([
      { start: events[1].time, end: events[1].time },
    ]);
  });
});

test("slack runs include a same-direction minimum below the threshold", () => {
  for (const [speed, kind] of [
    [0.2, "minFlood"],
    [-0.2, "minEbb"],
  ] as const) {
    const event: CurrentEvent = { time: new Date(t0 + 10 * M), speed, kind };
    const points = series([speed * 5, speed, speed * 5]);
    expect(slackRuns(points, [event], 0.5)).toHaveLength(1);
    expect(slackRuns(points, [event], 0.1)).toEqual([]);
    expect(slackRuns(points, [event], 0)).toEqual([]);
  }
});

test("slack runs include a minimum between out-of-band samples", () => {
  const minimum: CurrentEvent = { time: new Date(t0 + 5 * M), speed: 0.2, kind: "minFlood" };
  expect(slackRuns(series([1, 1]), [minimum], 0.5)).toHaveLength(1);
});

test("two minima stay separated by a faster maximum", () => {
  const events: CurrentEvent[] = [
    { time: new Date(t0 + 3 * M), speed: 0.2, kind: "minFlood" },
    { time: new Date(t0 + 5 * M), speed: 1, kind: "maxFlood" },
    { time: new Date(t0 + 7 * M), speed: 0.2, kind: "minFlood" },
  ];
  const runs = slackRuns(series([1, 1]), events, 0.5);
  expect(runs).toHaveLength(2);
  expect(runs[0].end.getTime()).toBeLessThan(t0 + 5 * M);
  expect(runs[1].start.getTime()).toBeGreaterThan(t0 + 5 * M);
});

test("retains a low-speed window already open at the series edge", () => {
  const runs = slackRuns(series([0.2, 0.4, 1]), [], 0.5);
  expect(runs).toHaveLength(1);
  expect(runs[0].start.getTime()).toBe(t0);
});

test("finds a sampled lull even when its event is not supplied", () => {
  expect(slackRuns(series([1, 0.2, 1]), [], 0.5)).toHaveLength(1);
});

test("a rotating current above the comfort speed has no window or slack reading at an axis crossing", () => {
  const points = [
    { time: new Date(t0), speed: 1, magnitude: Math.SQRT2, direction: 45 },
    { time: new Date(t0 + 10 * M), speed: -1, magnitude: Math.SQRT2, direction: 315 },
  ];
  const slack = slackAt(t0 + 5 * M);
  expect(slackRuns(points, [slack], 0.5)).toEqual([]);
  expect(slackWindowAround(points, slack.time, 0.5)).toBeUndefined();
  const reading = readCurrent(slack.time, points, [slack], {});
  expect(reading?.state).not.toBe("Slack");
  expect(reading?.magnitude).toBeCloseTo(1);
  expect(reading?.direction).toBeCloseTo(0);
});

test("rotary window boundaries use the full vector speed", () => {
  const magnitude = Math.hypot(1, 0.2);
  const angle = (Math.atan2(1, 0.2) * 180) / Math.PI;
  const points = [
    { time: new Date(t0), speed: 1, magnitude, direction: angle },
    { time: new Date(t0 + 10 * M), speed: -1, magnitude, direction: 360 - angle },
  ];
  const runs = slackRuns(points, [slackAt(t0 + 5 * M)], 0.5);
  expect(runs).toHaveLength(1);
  expect(currentWindows(points, [slackAt(t0 + 5 * M)], 0.5)[0].slackTimes).toEqual([]);
  const halfWidth = 5 * M * Math.sqrt(0.25 - 0.04);
  expect(runs[0].start.getTime()).toBeCloseTo(t0 + 5 * M - halfWidth, -1);
  expect(runs[0].end.getTime()).toBeCloseTo(t0 + 5 * M + halfWidth, -1);
});

test("a sampled peak keeps its bearing in a rotary window", () => {
  const peak = new Date(t0 + 15 * M);
  const points = [
    { time: new Date(t0), speed: 0.55, magnitude: 0.55, direction: 0 },
    { time: peak, speed: 0.6, magnitude: 0.6, direction: 0 },
    { time: new Date(t0 + 30 * M), speed: 0, magnitude: 0.6, direction: 90 },
    { time: new Date(t0 + 45 * M), speed: 0, magnitude: 0.6, direction: 90 },
  ];
  for (const speed of [0.6, 0.6001]) {
    const runs = slackRuns(points, [{ time: peak, speed, kind: "maxFlood" }], 0.5);
    expect(runs).toHaveLength(1);
    const northSquared = speed ** 2;
    const eastSquared = 0.6 ** 2;
    const denominator = northSquared + eastSquared;
    const offset = Math.sqrt(denominator * 0.5 ** 2 - northSquared * eastSquared);
    expect(runs[0].start.getTime()).toBeCloseTo(
      peak.getTime() + (15 * M * (northSquared - offset)) / denominator,
      -1,
    );
    expect(runs[0].end.getTime()).toBeCloseTo(
      peak.getTime() + (15 * M * (northSquared + offset)) / denominator,
      -1,
    );
  }
});

test("a measured axial minimum keeps its bearing beside a rotary sample", () => {
  const minimum = new Date(t0 + 15 * M);
  const points = [
    { time: new Date(t0), speed: 1, magnitude: 1, direction: 0 },
    { time: minimum, speed: 0.6, magnitude: 0.6, direction: 0 },
    { time: new Date(t0 + 30 * M), speed: 0, magnitude: 1, direction: 90 },
  ];
  const threshold = 0.5;
  expect(slackRuns(points, [], threshold)).toEqual([]);
  const runs = slackRuns(points, [{ time: minimum, speed: 0.4, kind: "minFlood" }], threshold);
  expect(runs).toHaveLength(1);
  expect(runs[0].start.getTime()).toBeCloseTo(t0 + 12.5 * M, -1);
  const fraction = (0.32 + Math.sqrt(0.52)) / 2.32;
  expect(runs[0].end.getTime()).toBeCloseTo(minimum.getTime() + 15 * M * fraction, -1);
  expect(slackRuns(points, [{ time: minimum, speed: -0.4, kind: "minEbb" }], threshold)).toEqual(
    [],
  );
});

test("a zero vector stays zero even when an event repeats its speed", () => {
  const points = [
    { time: new Date(t0), speed: 0, magnitude: 0 },
    { time: new Date(t0 + 15 * M), speed: 0, magnitude: 0.6, direction: 90 },
  ];
  const runs = slackRuns(points, [{ time: points[0].time, speed: 0, kind: "minFlood" }], 0.5);
  expect(runs).toHaveLength(1);
  expect(runs[0].start.getTime()).toBe(t0);
  expect(runs[0].end.getTime()).toBeCloseTo(t0 + 12.5 * M, -1);
});

test("current windows report their contained slack events", () => {
  const slack = slackAt(t0 + 10 * M);
  const withSlack = currentWindows(series([1, 0, -1]), [slack], 0.5);
  expect(withSlack).toHaveLength(1);
  expect(withSlack[0].slackTimes).toEqual([slack.time]);
  const lull = currentWindows(series([1, 0.2, 1]), [], 0.5);
  expect(lull).toHaveLength(1);
  expect(lull[0].slackTimes).toEqual([]);
});

test("a true zero-vector event is included in its rotary window", () => {
  const magnitude = Math.hypot(1, 0.3),
    bearing = (Math.atan2(1, 0.3) * 180) / Math.PI;
  const points = [
    { time: new Date(t0), speed: 1, magnitude, direction: bearing },
    { time: new Date(t0 + 10 * M), speed: -1, magnitude, direction: bearing + 180 },
  ];
  const slack = slackAt(t0 + 5 * M);
  expect(currentWindows(points, [slack], 0.5)[0].slackTimes).toEqual([slack.time]);
});

test("a single rotary sample only forms a window when it meets the threshold", () => {
  const points = [{ time: new Date(t0), speed: 0.1, magnitude: 0.3, direction: 90 }];
  expect(slackRuns(points, [], 0.5)).toEqual([{ start: points[0].time, end: points[0].time }]);
  expect(slackRuns(points, [], 0.2)).toEqual([]);
});

describe("slackRuns", () => {
  test("keeps a window shared by several slacks once", () => {
    const tl = series([1, 0.2, -0.2, 0.2, -0.2, -1]);
    const runs = slackRuns(
      tl,
      [slackAt(t0 + 15 * M), slackAt(t0 + 25 * M), slackAt(t0 + 35 * M)],
      0.5,
    );
    expect(runs).toHaveLength(1);
    expect(runs[0].start.getTime()).toBeLessThan(t0 + 10 * M);
    expect(runs[0].end.getTime()).toBeGreaterThan(t0 + 40 * M);
  });
  test("overlapping windows keep their full combined tail", () => {
    const runs = slackRuns(
      series([2, 1, -3, -4]),
      [slackAt(t0 + 12 * M), slackAt(t0 + 19 * M)],
      0.5,
    );
    expect(runs).toEqual([{ start: new Date(t0 + 11.25 * M), end: new Date(t0 + 19 * M) }]);
  });
  test("keeps separate windows apart and skips slacks outside the series", () => {
    const runs = slackRuns(timeline, [...events, slackAt(t0 + 12 * H), slackAt(t0 - H)], 0.5);
    expect(runs).toHaveLength(5);
  });
  test("a slack with no window is a zero-width window", () => {
    const slack = slackAt(t0 + 5 * M);
    expect(slackRuns(series([2, 1, 2]), [slack], 0.5)).toEqual([
      { start: slack.time, end: slack.time },
    ]);
  });
});

describe("readCurrent", () => {
  const dirs = { flood: 45, ebb: 225 };

  test("slack inside a window", () => {
    expect(readCurrent(new Date(t0 + 6 * H), timeline, events, dirs)).toMatchObject({
      state: "Slack",
    });
  });
  test("a weak maximum inside a comfort window still reads Max flood", () => {
    const max: CurrentEvent = { time: new Date(t0 + 10 * M), speed: 0.2, kind: "maxFlood" };
    expect(readCurrent(new Date(t0 + 10 * M), series([0.1, 0.2, 0.1]), [max], dirs)).toMatchObject({
      state: "Max flood",
      direction: 45,
    });
  });
  test("slack is tied to a predicted zero", () => {
    expect(readCurrent(new Date(t0 + 6 * H), timeline, events, dirs)?.state).toBe("Slack");
  });
  test("the phase and set stay readable on either side of zero", () => {
    expect(readCurrent(new Date(t0 + 6 * H - 5 * M), timeline, events, dirs)).toMatchObject({
      state: "Flooding",
      direction: 45,
    });
    expect(readCurrent(new Date(t0 + 6 * H + 5 * M), timeline, events, dirs)).toMatchObject({
      state: "Ebbing",
      direction: 225,
    });
  });
  test("max within a second of a max event", () => {
    expect(readCurrent(new Date(t0 + 3 * H), timeline, events, dirs)).toMatchObject({
      state: "Max flood",
      direction: 45,
    });
    expect(readCurrent(new Date(t0 + 9 * H), timeline, events, dirs)?.state).toBe("Max ebb");
  });
  test("flooding or ebbing, with the phase's set", () => {
    expect(readCurrent(new Date(t0 + 2 * H), timeline, events, dirs)).toMatchObject({
      state: "Flooding",
      direction: 45,
    });
    expect(readCurrent(new Date(t0 + 8 * H), timeline, events, dirs)).toMatchObject({
      state: "Ebbing",
      direction: 225,
    });
  });
  test("no direction when the station has none", () => {
    expect(readCurrent(new Date(t0 + 2 * H), timeline, events, {})).not.toHaveProperty("direction");
  });
  test("undefined outside the series", () => {
    expect(readCurrent(new Date(t0 - H), timeline, events, dirs)).toBeUndefined();
  });
  test("reads at the first and last sample instants", () => {
    expect(readCurrent(timeline[0].time, timeline, events, {})).toBeDefined();
    expect(readCurrent(timeline.at(-1)!.time, timeline, events, {})).toBeDefined();
    expect(
      readCurrent(new Date(timeline.at(-1)!.time.getTime() + 1), timeline, events, {}),
    ).toBeUndefined();
  });
});

describe("maxSpeeds", () => {
  const maxima: CurrentEvent[] = [
    { time: new Date(t0), speed: 4.2, kind: "maxFlood" },
    { time: new Date(t0 + 3 * H), speed: 0, kind: "slack" },
    { time: new Date(t0 + 6 * H), speed: -6.4, kind: "maxEbb" },
  ];
  test("is one direction's unsigned speeds", () => {
    expect(maxSpeeds(maxima, "maxEbb")).toEqual([6.4]);
    expect(maxSpeeds(maxima, "maxFlood")).toEqual([4.2]);
  });
});

test.each(["minFlood", "minEbb"] as const)("names %s without ranking it as a maximum", (kind) => {
  const time = new Date(t0 + H);
  const minima: CurrentEvent[] = [{ time, speed: kind === "minFlood" ? 0.01 : -0.01, kind }];
  const samples = [
    { time: new Date(t0), speed: minima[0].speed },
    { time: new Date(t0 + 2 * H), speed: minima[0].speed },
  ];
  expect(readCurrent(time, samples, minima, {})?.state).toBe(
    kind === "minFlood" ? "Minimum flood" : "Minimum ebb",
  );
  expect(maxSpeeds(minima, "maxFlood")).toEqual([]);
  expect(maxSpeeds(minima, "maxEbb")).toEqual([]);
});

test("preserves a verified rotary slack between samples even at zero threshold", () => {
  const time = new Date(t0 + 5 * M);
  const points = [
    { time: new Date(t0), speed: 0.1, magnitude: 1, direction: 45 },
    { time: new Date(t0 + 10 * M), speed: -0.1, magnitude: 1, direction: 135 },
  ];
  const event: CurrentEvent = { time, speed: 0, kind: "slack", verifiedZero: true };
  for (const threshold of [0, 0.1]) {
    expect(currentWindows(points, [event], threshold)).toEqual([
      { start: time, end: time, slackTimes: [time] },
    ]);
  }
});
