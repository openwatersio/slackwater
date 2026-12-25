import { describe, test, expect } from "vitest";
import {
  createCurrentPredictor,
  createSubordinateCurrentPredictor,
  reduceCurrentEvents,
  currentSpeedAt,
  slackWindows,
  currentWindows,
  type CurrentEvent,
  type CurrentPoint,
  type CurrentPredictor,
} from "../src/index.js";
import { findSlacks } from "../src/harmonics/extremes.js";

/** M2 angular speed in radians per hour; period ≈ 12.4206 h. */
const M2_W = (Math.PI / 180) * 28.9841042;

const hours = (n: number) => n * 3600 * 1000;

// The reference turns to ebb at 22:00 UTC and peaks at 01:00 the next day, past
// the last UTC day a query ending at 22:30 covers.
test("a subordinate slack keeps its offset when the next maximum is on a later day", () => {
  const reference = createCurrentPredictor([{ name: "S2", amplitude: 1, phase: 210 }], {});
  const station = createSubordinateCurrentPredictor(reference, {
    slackBeforeFloodOffset: 0,
    slackBeforeEbbOffset: 600,
    floodTimeOffset: 0,
    ebbTimeOffset: 0,
    floodSpeedRatio: 1,
    ebbSpeedRatio: 1,
  });
  for (const end of ["2026-08-25T22:30:00Z", "2026-08-26T22:30:00Z"]) {
    const [slack] = station
      .getEventsPrediction({ start: new Date("2026-08-25T21:00:00Z"), end: new Date(end) })
      .filter((e) => e.kind === "slack");
    const late = slack.time.getTime() - Date.parse("2026-08-25T22:10:00Z");
    expect(Math.abs(late), `query to ${end}`).toBeLessThan(1000);
  }
});

describe("the search for a subordinate slack's next maximum", () => {
  const offsets = {
    slackBeforeFloodOffset: 0,
    slackBeforeEbbOffset: 600,
    floodTimeOffset: 0,
    ebbTimeOffset: 0,
    floodSpeedRatio: 1,
    ebbSpeedRatio: 1,
  };
  const start = new Date("2026-08-25T21:00:00Z");
  const end = new Date("2026-08-25T22:30:00Z");
  const counted = (amplitude: number) => {
    const reference = createCurrentPredictor([{ name: "S2", amplitude, phase: 210 }], {});
    let searches = 0;
    return {
      searches: () => searches,
      reference: {
        ...reference,
        getAxisEventsForReduction: (span: { start: Date; end: Date }) => {
          searches++;
          return reference.getAxisEventsForReduction!(span);
        },
      },
    };
  };

  test("reaches a maximum a season away", () => {
    // An annual current turns to ebb at 19:10:46 UTC on 21 June and peaks in September.
    const reference = createCurrentPredictor([{ name: "SA", amplitude: 1, phase: 0 }], {});
    const [slack] = createSubordinateCurrentPredictor(reference, offsets).getEventsPrediction({
      start: new Date("2026-06-21T00:00:00Z"),
      end: new Date("2026-06-21T20:00:00Z"),
    });
    const late = slack.time.getTime() - Date.parse("2026-06-21T19:20:46Z");
    expect(Math.abs(late)).toBeLessThan(2000);
  });

  test("is skipped when both slack offsets are the same", () => {
    const { reference, searches } = counted(1);
    const same = { ...offsets, slackBeforeEbbOffset: 0 };
    createSubordinateCurrentPredictor(reference, same).getEventsPrediction({ start, end });
    expect(searches()).toBe(1);
  });

  test("is skipped when neither offset puts the slack in the window", () => {
    const { reference, searches } = counted(1);
    const early = new Date("2026-08-25T21:30:00Z");
    createSubordinateCurrentPredictor(reference, offsets).getEventsPrediction({
      start,
      end: early,
    });
    expect(searches()).toBe(1);
  });

  test("ends for a current too weak to have a maximum", () => {
    const { reference, searches } = counted(0.001);
    const events = createSubordinateCurrentPredictor(reference, offsets).getEventsPrediction({
      start,
      end,
    });
    expect(events.map((e) => e.kind)).toEqual(["slack"]);
    expect(searches()).toBeLessThan(15);
  });
});

describe("findSlacks", () => {
  // A pure single-M2 current: v(t) = cos(w·t + π/2). Slacks are the zeros of
  // cos, every half period T/2 ≈ 6.2103 h. Predicted independent of the engine.
  test("matches an analytic single-M2 current", () => {
    const params = [{ A: 1, w: M2_W, phi: Math.PI / 2 }];
    const slacks = findSlacks(0, 48, { startMs: 0, getParams: () => params });

    // ~48 h / (M2 half-period 6.2103 h) ≈ 7–8 zero crossings.
    expect(slacks.length).toBeGreaterThanOrEqual(7);
    expect(slacks.length).toBeLessThanOrEqual(9);
    for (const slack of slacks) {
      expect(Math.abs(slack.speed)).toBeLessThan(1e-3);
    }
    for (let i = 1; i < slacks.length; i++) {
      const gap = (slacks[i].time.getTime() - slacks[i - 1].time.getTime()) / hours(1);
      expect(gap).toBeWithin(6.2103, 0.1);
    }
  });

  test("returns nothing without constituents", () => {
    expect(findSlacks(0, 48, { startMs: 0, getParams: () => [] })).toEqual([]);
  });

  test("returns nothing for a constant offset alone", () => {
    // Z0 has speed 0: it shifts the level but produces no zero-crossings.
    const params = [{ A: 0.5, w: 0, phi: 0 }];
    expect(findSlacks(0, 48, { startMs: 0, getParams: () => params })).toEqual([]);
  });
});

test("a constant cross-current prevents zero-current slack events", () => {
  const station = createCurrentPredictor([{ name: "S2", amplitude: 1, phase: 0 }], {
    minorMeanFlow: 1,
  });
  const start = new Date("2026-01-01T00:00:00Z"),
    end = new Date("2026-01-02T00:00:00Z");
  expect(
    station.getEventsPrediction({ start, end }).filter((event) => event.kind === "slack"),
  ).toEqual([]);
});

test("a predicted vector without a bearing keeps its measured magnitude", () => {
  const station = createCurrentPredictor([], { meanFlow: 1, minorMeanFlow: 1 });
  const start = new Date("2026-01-01T00:00:00Z");
  const point = station.getTimelinePrediction({
    start,
    end: new Date(start.getTime() + 3600000),
    timeFidelity: 600,
  })[0];
  expect(point.magnitude).toBeCloseTo(Math.SQRT2);
  expect(point.magnitudeIsKnown).toBe(true);
  expect(point.direction).toBeUndefined();
});

test("a rotating prediction retains simultaneous zero-current slack events", () => {
  const c = [{ name: "M2", amplitude: 1, phase: 0 }];
  const station = createCurrentPredictor(c, { minorConstituents: c });
  const start = new Date("2026-01-01T00:00:00Z"),
    end = new Date("2026-01-04T00:00:00Z");
  const actual = station
    .getEventsPrediction({ start, end })
    .filter((event) => event.kind === "slack");
  const axial = createCurrentPredictor(c, {})
    .getEventsPrediction({ start, end })
    .filter((event) => event.kind === "slack");
  expect(actual).toHaveLength(axial.length);
  expect(actual.length).toBeGreaterThan(0);
  for (let i = 0; i < actual.length; i++)
    expect(Math.abs(actual[i].time.getTime() - axial[i].time.getTime())).toBeLessThan(500);
});

test("a predicted true rotary slack is associated with its full-speed window", () => {
  const c = [{ name: "M2", amplitude: 1, phase: 37 }];
  const station = createCurrentPredictor(c, { minorConstituents: c, azimuth: 0 });
  const start = new Date("2026-01-01T00:00:00Z"),
    end = new Date("2026-01-02T00:00:00Z");
  const events = station.getEventsPrediction({ start, end });
  const timeline = station.getTimelinePrediction({ start, end, timeFidelity: 600 });
  const slack = events.find(
    (event) => event.kind === "slack" && event.time >= start && event.time <= end,
  )!;
  expect(slack).toBeDefined();
  expect(
    currentWindows(timeline, events, 0.5).some((window) =>
      window.slackTimes.some((time) => time.getTime() === slack.time.getTime()),
    ),
  ).toBe(true);
});

describe("createCurrentPredictor", () => {
  test.each([2, -2])("distinguishes same-sign minima with mean flow %s", (meanFlow) => {
    const station = createCurrentPredictor([{ name: "S2", amplitude: 1, phase: 0 }], {
      meanFlow,
      floodDirection: 90,
      ebbDirection: 270,
    });
    const events = station.getEventsPrediction({
      start: new Date("2026-03-01Z"),
      end: new Date("2026-03-01T23:59:59Z"),
    });
    expect(events.some((e) => e.kind === "slack")).toBe(false);
    const minimum = meanFlow > 0 ? "minFlood" : "minEbb";
    const maximum = meanFlow > 0 ? "maxFlood" : "maxEbb";
    expect(events.filter((e) => e.kind === minimum)).toHaveLength(2);
    expect(events.filter((e) => e.kind === maximum)).toHaveLength(2);
    for (const e of events) {
      expect(e.speed).toBeCloseTo(
        e.kind === minimum ? Math.sign(meanFlow) : 3 * Math.sign(meanFlow),
        3,
      );
      expect(e.direction).toBe(meanFlow > 0 ? 90 : 270);
    }
  });

  // A reversing current from a couple of constituents. Assert only structural
  // invariants true for any correct reversing current — no external oracle.
  test("event structure is consistent", () => {
    const station = createCurrentPredictor(
      [
        { name: "M2", amplitude: 2.0, phase: 40 },
        { name: "K1", amplitude: 0.5, phase: 200 },
        { name: "NOT_A_CONSTITUENT", amplitude: 9, phase: 0 },
      ],
      { floodDirection: 120, ebbDirection: 300 },
    );
    const start = new Date("2026-03-01T00:00:00Z");
    const end = new Date("2026-03-02T00:00:00Z");

    const timeline = station.getTimelinePrediction({ start, end });
    expect(timeline.length).toBeGreaterThan(0);
    const maxAbs = Math.max(...timeline.map((p) => Math.abs(p.speed)));
    expect(maxAbs).toBeGreaterThan(1.0);

    const events = station.getEventsPrediction({ start, end });
    const maxima = events.filter((e) => e.kind !== "slack");
    expect(maxima.some((e) => e.kind === "maxFlood")).toBe(true);
    expect(maxima.some((e) => e.kind === "maxEbb")).toBe(true);
    for (const m of maxima) {
      if (m.kind === "maxFlood") {
        expect(m.speed).toBeGreaterThan(0);
        expect(m.direction).toBe(120);
      } else {
        expect(m.speed).toBeLessThan(0);
        expect(m.direction).toBe(300);
      }
    }

    const slacks = events.filter((e) => e.kind === "slack");
    expect(slacks.length).toBeGreaterThan(0);
    for (const s of slacks) {
      expect(Math.abs(s.speed)).toBeLessThan(1e-3);
      expect(s.direction).toBeUndefined();
    }

    for (let i = 1; i < events.length; i++) {
      expect(events[i].time.getTime()).toBeGreaterThanOrEqual(events[i - 1].time.getTime());
    }
  });

  test("events leave out directions that aren't given", () => {
    const station = createCurrentPredictor([{ name: "M2", amplitude: 2.0, phase: 40 }], {});
    expect(station.floodDirection).toBeUndefined();
    expect(station.ebbDirection).toBeUndefined();
    const events = station.getEventsPrediction({
      start: new Date("2026-03-01T00:00:00Z"),
      end: new Date("2026-03-02T00:00:00Z"),
    });
    expect(events.some((e) => e.kind === "maxFlood")).toBe(true);
    expect(events.some((e) => e.kind === "maxEbb")).toBe(true);
    for (const event of events) expect(event).not.toHaveProperty("direction");
  });

  test("events are trimmed to the requested days", () => {
    const station = createCurrentPredictor([{ name: "M2", amplitude: 2.0, phase: 40 }], {
      floodDirection: 100,
      ebbDirection: 280,
    });
    // A span inside one UTC day returns that whole day's events.
    const events = station.getEventsPrediction({
      start: new Date("2026-03-01T10:00:00Z"),
      end: new Date("2026-03-01T11:00:00Z"),
    });
    expect(events.length).toBeGreaterThan(4);
    for (const e of events) {
      expect(e.time.getTime()).toBeGreaterThanOrEqual(Date.parse("2026-03-01T00:00:00Z"));
      expect(e.time.getTime()).toBeLessThan(Date.parse("2026-03-02T00:00:00Z"));
    }
  });

  test("rejects an inverted time span", () => {
    const station = createCurrentPredictor([{ name: "M2", amplitude: 1, phase: 0 }], {
      floodDirection: 0,
      ebbDirection: 180,
    });
    const start = new Date("2026-03-02T00:00:00Z");
    const end = new Date("2026-03-01T00:00:00Z");
    expect(() => station.getEventsPrediction({ start, end })).toThrow(
      "Start time must be before end time",
    );
    expect(() => station.getTimelinePrediction({ start, end })).toThrow(
      "Start time must be before end time",
    );
  });
});

describe("createSubordinateCurrentPredictor", () => {
  const start = new Date("2026-03-01T00:00:00Z");
  const end = new Date("2026-03-02T00:00:00Z");
  const reference = createCurrentPredictor([{ name: "M2", amplitude: 2.0, phase: 40 }], {
    floodDirection: 100,
    ebbDirection: 280,
  });
  const sub = createSubordinateCurrentPredictor(reference, {
    slackBeforeFloodOffset: 600,
    slackBeforeEbbOffset: -900,
    floodTimeOffset: -1800,
    ebbTimeOffset: 1200,
    floodSpeedRatio: 1.5,
    ebbSpeedRatio: 0.8,
    floodDirection: 110,
    ebbDirection: 290,
  });

  test("preserves the receiver of a custom reference predictor", () => {
    const custom = {
      events: reference.getEventsPrediction({ start, end }),
      getEventsPrediction() {
        return this.events;
      },
      getTimelinePrediction: reference.getTimelinePrediction,
    };
    const predictor = createSubordinateCurrentPredictor(custom, {
      slackBeforeFloodOffset: 0,
      slackBeforeEbbOffset: 0,
      floodTimeOffset: 0,
      ebbTimeOffset: 0,
      floodSpeedRatio: 1,
      ebbSpeedRatio: 1,
    });
    expect(predictor.getEventsPrediction({ start, end }).map((event) => event.time)).toEqual(
      custom.events
        .filter((event) => event.time >= start && event.time <= end)
        .map((event) => event.time),
    );
  });

  // NOAA's subordinate reduction: two slack offsets (before-flood, before-ebb),
  // two peak time offsets, two speed ratios. A slack is shifted by the offset
  // that matches the phase it precedes (its next non-slack event's kind).
  test("shifts and scales the reference events", () => {
    const subEvents = sub.getEventsPrediction({ start, end });
    expect(subEvents.length).toBeGreaterThan(0);

    // Sign-consistent labels; slacks are exactly zero.
    for (const e of subEvents) {
      if (e.kind === "maxFlood") expect(e.speed).toBeGreaterThan(0);
      if (e.kind === "maxEbb") expect(e.speed).toBeLessThan(0);
      if (e.kind === "slack") expect(e.speed).toBe(0);
    }

    // Flood peaks: reconstruct expected time/speed from the reference (undo
    // the -1800 s flood time offset, expect speed × 1.5).
    const refFlood = reference
      .getEventsPrediction({
        start: new Date(start.getTime() - hours(2)),
        end: new Date(end.getTime() + hours(2)),
      })
      .filter((e) => e.kind === "maxFlood");
    const subFlood = subEvents.filter((e) => e.kind === "maxFlood");
    expect(subFlood.length).toBeGreaterThan(0);
    for (const sf of subFlood) {
      expect(sf.direction).toBe(110);
      const orig = sf.time.getTime() + 1800 * 1000;
      const r = refFlood.reduce((a, b) =>
        Math.abs(a.time.getTime() - orig) < Math.abs(b.time.getTime() - orig) ? a : b,
      );
      expect(Math.abs(r.time.getTime() - orig)).toBeLessThan(2000);
      expect(sf.speed).toBeWithin(r.speed * 1.5, 1e-3);
    }
  });

  test("rejects an inverted time span", () => {
    expect(() => sub.getEventsPrediction({ start: end, end: start })).toThrow(
      "Start time must be before end time",
    );
    expect(() => sub.getTimelinePrediction({ start: end, end: start })).toThrow(
      "Start time must be before end time",
    );
  });

  test("holds flat when the reference produces too few events", () => {
    const still: CurrentPredictor = {
      floodDirection: 0,
      ebbDirection: 180,
      getEventsPrediction: () => [],
      getTimelinePrediction: () => [],
    };
    const subOfStill = createSubordinateCurrentPredictor(still, {
      slackBeforeFloodOffset: 0,
      slackBeforeEbbOffset: 0,
      floodTimeOffset: 0,
      ebbTimeOffset: 0,
      floodSpeedRatio: 1,
      ebbSpeedRatio: 1,
      floodDirection: 0,
      ebbDirection: 180,
    });
    const timeline = subOfStill.getTimelinePrediction({
      start,
      end: new Date(start.getTime() + hours(1)),
    });
    expect(timeline.every((p) => p.speed === 0)).toBe(true);

    const one: CurrentPredictor = {
      ...still,
      getEventsPrediction: () => [{ time: start, speed: 1.25, kind: "maxFlood" }],
    };
    const subOfOne = createSubordinateCurrentPredictor(one, {
      slackBeforeFloodOffset: 0,
      slackBeforeEbbOffset: 0,
      floodTimeOffset: 0,
      ebbTimeOffset: 0,
      floodSpeedRatio: 1,
      ebbSpeedRatio: 1,
      floodDirection: 0,
      ebbDirection: 180,
    });
    const held = subOfOne.getTimelinePrediction({
      start,
      end: new Date(start.getTime() + hours(1)),
    });
    expect(held.every((p) => p.speed === 1.25)).toBe(true);
  });
});

describe("reduceCurrentEvents", () => {
  const offsets = {
    slackBeforeFloodOffset: 600,
    slackBeforeEbbOffset: -900,
    floodTimeOffset: -1800,
    ebbTimeOffset: 1200,
    floodSpeedRatio: 1.5,
    ebbSpeedRatio: 0.8,
    floodDirection: 110,
    ebbDirection: 290,
  };
  const at = (h: number) => new Date(hours(h));

  test("minima use signed phase adjustments and do not choose a slack offset", () => {
    const events: CurrentEvent[] = [
      { time: at(0), speed: 0, kind: "slack" },
      { time: at(2), speed: 0.4, kind: "minFlood" },
      { time: at(4), speed: -0.3, kind: "minEbb" },
      { time: at(6), speed: -2, kind: "maxEbb" },
    ];
    const reduced = reduceCurrentEvents(events, offsets);
    expect(reduced[0].time).toEqual(new Date(-900_000));
    expect(reduced[1]).toEqual({
      time: new Date(hours(2) - 1800_000),
      speed: 0.4 * 1.5,
      kind: "minFlood",
      direction: 110,
    });
    expect(reduced[2]).toEqual({
      time: new Date(hours(4) + 1200_000),
      speed: -0.3 * 0.8,
      kind: "minEbb",
      direction: 290,
    });
    expect(currentSpeedAt(reduced, reduced[1].time)).toBeCloseTo(reduced[1].speed);
  });

  test("a slack takes the offset of the phase it precedes", () => {
    const reduced = reduceCurrentEvents(
      [
        { time: at(0), speed: 0, kind: "slack" },
        { time: at(3), speed: 2, kind: "maxFlood" },
        { time: at(6), speed: 0, kind: "slack" },
        { time: at(9), speed: -1, kind: "maxEbb" },
        { time: at(12), speed: 0, kind: "slack" },
      ],
      offsets,
    );
    expect(reduced.map((e) => e.kind)).toEqual(["slack", "maxFlood", "slack", "maxEbb", "slack"]);
    // Slack before flood: +600 s. Slack before ebb: -900 s.
    expect(reduced[0].time).toEqual(new Date(at(0).getTime() + 600_000));
    expect(reduced[2].time).toEqual(new Date(at(6).getTime() - 900_000));
    // A trailing slack with no following phase defaults to the flood offset.
    expect(reduced[4].time).toEqual(new Date(at(12).getTime() + 600_000));
    // Peaks shift and scale per phase, carrying the subordinate's directions.
    expect(reduced[1]).toEqual({
      time: new Date(at(3).getTime() - 1800_000),
      speed: 3,
      kind: "maxFlood",
      direction: 110,
    });
    expect(reduced[3]).toEqual({
      time: new Date(at(9).getTime() + 1200_000),
      speed: -0.8,
      kind: "maxEbb",
      direction: 290,
    });
  });

  test("peaks leave out directions the subordinate doesn't give", () => {
    const { floodDirection: _flood, ebbDirection: _ebb, ...noDirections } = offsets;
    const reduced = reduceCurrentEvents(
      [
        { time: at(3), speed: 2, kind: "maxFlood", direction: 45 },
        { time: at(9), speed: -1, kind: "maxEbb", direction: 225 },
      ],
      noDirections,
    );
    for (const event of reduced) expect(event).not.toHaveProperty("direction");
  });

  test("re-sorts when unequal offsets reorder neighbours", () => {
    const reduced = reduceCurrentEvents(
      [
        { time: at(0), speed: 0, kind: "slack" }, // precedes flood: +1800 s
        { time: at(0.25), speed: 2, kind: "maxFlood" }, // -1800 s
      ],
      { ...offsets, slackBeforeFloodOffset: 1800, floodTimeOffset: -1800 },
    );
    expect(reduced.map((e) => e.kind)).toEqual(["maxFlood", "slack"]);
  });
});

describe("currentSpeedAt", () => {
  test("interpolates a half-cosine between bracketing events", () => {
    const events: CurrentEvent[] = [
      { time: new Date(0), speed: 2, kind: "maxFlood" },
      { time: new Date(hours(3)), speed: -1, kind: "maxEbb" },
    ];
    expect(currentSpeedAt(events, new Date(0))).toBeWithin(2, 1e-9);
    // Midpoint of the half-cosine is the mean of the knots.
    expect(currentSpeedAt(events, new Date(hours(1.5)))).toBeWithin(0.5, 1e-9);
    expect(currentSpeedAt(events, new Date(hours(3)))).toBeWithin(-1, 1e-9);
    // Outside the bracketed span the nearest knot's value holds flat.
    expect(currentSpeedAt(events, new Date(hours(4)))).toBeWithin(-1, 1e-9);
  });

  test("holds flat with fewer than two events", () => {
    expect(currentSpeedAt([], new Date(0))).toBe(0);
    expect(
      currentSpeedAt([{ time: new Date(0), speed: 1.5, kind: "maxFlood" }], new Date(hours(5))),
    ).toBe(1.5);
  });
});

describe("slackWindows", () => {
  const sample = (h: number, speed: number): CurrentPoint => ({
    time: new Date(hours(h)),
    hour: h,
    speed,
  });

  test("does not invent a window when a measured vector has unknown direction", () => {
    const timeline = [
      { ...sample(0, -1), magnitude: 1, magnitudeIsKnown: true },
      { ...sample(0.5, 0), magnitude: 1, magnitudeIsKnown: true },
      { ...sample(1, 1), magnitude: 1, magnitudeIsKnown: true },
    ];
    expect(slackWindows(timeline, 0.5)).toEqual([]);
  });

  test("interpolates the band crossings around a reversal", () => {
    const timeline = [sample(0, 2), sample(1, 1), sample(2, -1), sample(3, -2)];
    const windows = slackWindows(timeline, 1);
    expect(windows.length).toBe(1);
    // |speed| crosses 1 kn exactly at the knots here.
    expect(windows[0].start).toEqual(new Date(hours(1)));
    expect(windows[0].end).toEqual(new Date(hours(2)));

    // Crossings between samples are interpolated, not snapped to samples.
    const between = slackWindows([sample(0, 2), sample(2, 0), sample(4, -2)], 1);
    expect(between.length).toBe(1);
    expect(between[0].start).toEqual(new Date(hours(1)));
    expect(between[0].end).toEqual(new Date(hours(3)));
  });

  test("the threshold applies to full rotary speed, including cross-flow", () => {
    const magnitude = Math.SQRT2;
    const points = [sample(0, 1), sample(1, -1)].map((point, index) => ({
      ...point,
      magnitude,
      direction: index === 0 ? 45 : 315,
    }));
    expect(slackWindows(points, 0.5)).toEqual([]);
    const window = slackWindows(points, 1.1);
    expect(window).toHaveLength(1);
    expect(window[0].start.getTime()).toBeLessThan(hours(0.5));
    expect(window[0].end.getTime()).toBeGreaterThan(hours(0.5));
  });

  test("a lull below the threshold is a window even without reversal", () => {
    for (const sign of [1, -1]) {
      const windows = slackWindows(
        [sample(0, 2 * sign), sample(1, 0.5 * sign), sample(2, 2 * sign)],
        1,
      );
      expect(windows).toHaveLength(1);
      expect(windows[0].start.getTime()).toBeCloseTo(hours(2 / 3), -2);
      expect(windows[0].end.getTime()).toBeCloseTo(hours(4 / 3), -2);
    }
  });

  test("a band edge on the reversal step interpolates the signed speed", () => {
    const at = (s: number, speed: number): CurrentPoint => ({
      time: new Date(s * 1000),
      hour: s / 3600,
      speed,
    });

    // Entering: −1 kn → +0.1 kn crosses −0.15 kn at 463.6 s, not the folded
    // |speed| crossing at 566.7 s.
    const entering = slackWindows([at(0, -1), at(600, 0.1)], 0.15);
    expect(entering.length).toBe(1);
    expect(entering[0].start.getTime() / 1000).toBeCloseTo(463.6, 1);

    // Leaving: +0.1 kn → −1 kn crosses −0.15 kn at 136.4 s, not 33.3 s.
    const leaving = slackWindows([at(0, 0.1), at(600, -1)], 0.15);
    expect(leaving.length).toBe(1);
    expect(leaving[0].end.getTime() / 1000).toBeCloseTo(136.4, 1);
  });

  test("a reversal landing on an exact-zero sample still counts", () => {
    const windows = slackWindows([sample(0, 2), sample(1, 0), sample(2, -2)], 1);
    expect(windows.length).toBe(1);
  });

  test("a sub-threshold blip between two reversals stays one run", () => {
    const timeline = [sample(0, 2), sample(1, 0.5), sample(2, -0.5), sample(3, 0.5), sample(4, 2)];
    const windows = slackWindows(timeline, 1);
    expect(windows.length).toBe(1);
  });

  test("a window open at the frame edge ends at the edge", () => {
    const timeline = [sample(0, 2), sample(1, 0.5), sample(2, -0.5)];
    const windows = slackWindows(timeline, 1);
    expect(windows.length).toBe(1);
    expect(windows[0].end).toEqual(timeline[2].time);

    // A frame that starts inside the band opens at the first sample.
    const openStart = slackWindows([sample(0, 0.5), sample(1, -0.5), sample(2, -2)], 1);
    expect(openStart.length).toBe(1);
    expect(openStart[0].start).toEqual(new Date(0));
  });

  test("an empty timeline has no windows", () => {
    expect(slackWindows([], 1)).toEqual([]);
  });
});
