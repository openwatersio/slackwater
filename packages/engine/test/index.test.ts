import { describe, it, expect } from "vitest";
import mockConstituents from "./_mocks/constituents.js";
import { createTidePredictor, type TidePrediction } from "../src/index.js";
import type { ExtremeOffsets } from "../src/harmonics/index.js";

const startDate = new Date("2019-09-01T00:00:00Z");
const endDate = new Date("2019-09-01T06:00:00Z");

describe("Tidal station", () => {
  it("reuses subordinate turns for exact point predictions in any order", () => {
    const start = new Date("2026-06-01T03:09:00.125Z");
    const end = new Date(start.getTime() + 3 * 86400000);
    const offsets: ExtremeOffsets = {
      height: { high: 1.1, low: 0.9, type: "ratio" },
      time: { high: 15, low: -20 },
    };
    for (const constituents of [mockConstituents, [{ name: "M2", amplitude: 0.001, phase: 0 }]]) {
      const predictor = createTidePredictor(constituents);
      const curve = predictor.subordinateCurve({ start, end, offsets });
      const turns = predictor.getExtremesPrediction({ start, end, offsets });
      for (const time of [end, start, ...turns.reverse().map((turn) => turn.time)]) {
        expect(curve.height(time)).toBe(predictor.getWaterLevelAtTime({ time, offsets }).level);
      }
      expect(() => curve.height(new Date(start.getTime() - 1))).toThrow(RangeError);
      expect(() => curve.height(new Date(end.getTime() + 1))).toThrow(RangeError);
      expect(() => curve.height(new Date(NaN))).toThrow(RangeError);
      expect(() => predictor.subordinateCurve({ start: end, end: start, offsets })).toThrow(
        RangeError,
      );
    }
  });

  it("prepares a single instant with zero prominence and keeps the supplied offsets", () => {
    const predictor = createTidePredictor([{ name: "M2", amplitude: 0.001, phase: 30 }], {
      prominenceThreshold: 0,
    });
    const time = new Date("2026-06-01T03:09:00.125Z");
    const offsets: ExtremeOffsets = { height: { type: "fixed", high: 0.2 } };
    const curve = predictor.subordinateCurve({ start: time, end: time, offsets });
    const expected = predictor.getWaterLevelAtTime({ time, offsets }).level;
    offsets.height!.high = 0.5;
    expect(curve.height(time)).toBe(expected);
    expect(() => predictor.subordinateCurve({ start: time, end: new Date(NaN), offsets })).toThrow(
      RangeError,
    );
  });

  it("preserves getter-backed height and time corrections when preparing a curve", () => {
    const time = new Date("2026-06-01T03:09:00.125Z");
    const predictor = createTidePredictor([{ name: "M2", amplitude: 1, phase: 30 }]);
    class Heights {
      get type() {
        return "fixed" as const;
      }
      get high() {
        return 0.2;
      }
      get low() {
        return -0.1;
      }
    }
    class Times {
      get high() {
        return 15;
      }
      get low() {
        return -20;
      }
    }
    const offsets = { height: new Heights(), time: new Times() };
    const curve = predictor.subordinateCurve({ start: time, end: time, offsets });
    expect(curve.height(time)).toBe(predictor.getWaterLevelAtTime({ time, offsets }).level);
  });

  it("it is created correctly", () => {
    let stationCreated = true;

    try {
      createTidePredictor(mockConstituents);
    } catch {
      stationCreated = false;
    }
    expect(stationCreated).toBe(true);

    try {
      createTidePredictor(mockConstituents);
    } catch {
      stationCreated = false;
    }
    expect(stationCreated).toBe(true);
  });

  it("it predicts the tides in a timeline", () => {
    const results = createTidePredictor(mockConstituents).getTimelinePrediction({
      start: startDate,
      end: endDate,
    });
    expect(results.length).toBe(37);
    expect(results[0].level).toBeCloseTo(-1.3396624, 3);
    const lastResult = results.pop();
    expect(lastResult?.level).toBeCloseTo(2.8471354, 3);
  });

  it("it predicts the tides in a timeline with time fidelity", () => {
    const results = createTidePredictor(mockConstituents).getTimelinePrediction({
      start: startDate,
      end: endDate,
      timeFidelity: 60,
    });
    expect(results.length).toBe(361);
    expect(results[0].level).toBeCloseTo(-1.3396624, 3);
    const lastResult = results.pop();
    expect(lastResult?.level).toBeCloseTo(2.8471354, 3);
  });

  it("it predicts the tidal extremes", () => {
    const results = createTidePredictor(mockConstituents).getExtremesPrediction({
      start: startDate,
      end: endDate,
    });
    expect(results[0].level).toBeCloseTo(-1.55875041, 4);
  });

  it("it fetches a single water level", () => {
    const result = createTidePredictor(mockConstituents).getWaterLevelAtTime({
      time: startDate,
    });
    expect(result.level).toBeCloseTo(-1.3396815, 4);
  });

  describe("water level between timeline steps", () => {
    const time = new Date("2026-06-01T03:09:00Z");
    // 03:09 lies on the one-minute grid, so this timeline's first point is unsnapped.
    const levelAt = (predictor: TidePrediction, offsets?: ExtremeOffsets) =>
      predictor.getTimelinePrediction({
        start: time,
        end: new Date(time.getTime() + 60 * 1000),
        timeFidelity: 60,
        offsets,
      })[0].level;

    it("evaluates a reference station at the requested time", () => {
      const predictor = createTidePredictor([{ name: "M2", amplitude: 1, phase: 0 }]);
      const result = predictor.getWaterLevelAtTime({ time });
      expect(result.time).toEqual(time);
      expect(result.level).toBeCloseTo(0.2334, 3);
      expect(result.level).toBeCloseTo(levelAt(predictor), 6);
    });

    it("evaluates a subordinate station at the requested time", () => {
      const predictor = createTidePredictor(mockConstituents);
      const offsets: ExtremeOffsets = {
        height: { high: 1.1, low: 0.9, type: "ratio" },
        time: { high: 15, low: 20 },
      };
      const result = predictor.getWaterLevelAtTime({ time, offsets });
      expect(result.time).toEqual(time);
      expect(result.level).toBeCloseTo(levelAt(predictor, offsets), 6);
    });
  });

  it("it adds offset phases", () => {
    const results = createTidePredictor(mockConstituents, {
      offset: 3,
    }).getExtremesPrediction({ start: startDate, end: endDate });

    expect(results[0].level).toBeCloseTo(1.44124959, 4);
  });

  it("equivalent instants in different timezones yield identical extremes", () => {
    const predictor = createTidePredictor(mockConstituents);

    const utc = { start: new Date("2019-09-01T00:00:00Z"), end: new Date("2019-09-01T06:00:00Z") };
    const newYork = {
      start: new Date("2019-08-31T20:00:00-04:00"),
      end: new Date("2019-09-01T02:00:00-04:00"),
    };
    const tokyo = {
      start: new Date("2019-09-01T09:00:00+09:00"),
      end: new Date("2019-09-01T15:00:00+09:00"),
    };

    const baseline = predictor.getExtremesPrediction(utc);
    const ny = predictor.getExtremesPrediction(newYork);
    const jp = predictor.getExtremesPrediction(tokyo);

    [ny, jp].forEach((result) => {
      expect(result.length).toBe(baseline.length);
      result.forEach((extreme, index) => {
        expect(extreme.time.valueOf()).toBe(baseline[index].time.valueOf());
        expect(extreme.level).toBeCloseTo(baseline[index].level, 6);
      });
    });
  });
});
