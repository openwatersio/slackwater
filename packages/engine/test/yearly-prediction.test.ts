import { loadStations } from "@slackwater/database";
import { expect, test } from "vitest";
import { astro, constituents, createTidePredictor } from "../src/index.js";
import { schureman } from "../src/node-corrections/index.js";
import fixture from "../../../fixtures/yearly-tide-prediction.json";

const { constants } = fixture;
const start = new Date(fixture.points[0].time);
const end = new Date(fixture.points.at(-1)!.time);
const yearly = createTidePredictor(constants, { nodeCorrections: "schureman", nodal: "yearly" });

test.each(["Yearly", "exact", null])("rejects unsupported tide prediction mode %j", (nodal) => {
  expect(() => createTidePredictor(constants, { nodal: nodal as unknown as "yearly" })).toThrow(
    "invalidNodal",
  );
});

function expectedHeight(time: Date) {
  const year = time.getUTCFullYear();
  const january = new Date(Date.UTC(year, 0, 1));
  const july = new Date(Date.UTC(year, 6, 2));
  const hours = (time.getTime() - january.getTime()) / 3600000;
  return constants.reduce((sum, { name, amplitude, phase }) => {
    const line = constituents[name];
    const argument = line.value(astro(january)) + hours * line.speed;
    const { f, u } = line.correction(astro(july), schureman, astro(january));
    return sum + amplitude * f * Math.cos(((argument + u - phase) * Math.PI) / 180);
  }, 0);
}

test("uses the same UTC yearly terms for point and timeline predictions across New Year", () => {
  const points = yearly.getTimelinePrediction({ start, end, timeFidelity: 3600 });
  expect(points).toHaveLength(3);
  for (const [i, { time, level }] of points.entries()) {
    expect(level).toBeCloseTo(fixture.points[i].level, 10);
    expect(yearly.getWaterLevelAtTime({ time }).level).toBeCloseTo(expectedHeight(time), 10);
    expect(level).toBeCloseTo(expectedHeight(time), 10);
  }
});

test("finds turns on both sides of New Year using each year's harmonic terms", () => {
  const extremes = yearly.getExtremesPrediction({
    start: new Date(fixture.extremeStart),
    end: new Date(fixture.extremeEnd),
  });
  expect(extremes).toHaveLength(fixture.extremes.length);
  for (const [i, { time, level }] of extremes.entries()) {
    expect(time.toISOString()).toBe(fixture.extremes[i].time);
    expect(level).toBeCloseTo(fixture.extremes[i].level, 10);
  }
});

test("uses the reference year when subordinate offsets move the timeline across New Year", () => {
  const start = new Date("2027-01-01T01:00:00Z");
  const end = new Date("2027-01-01T03:00:00Z");
  const offsets = {
    time: { high: 120, low: 120 },
    height: { type: "fixed" as const, high: 0.4, low: 0.4 },
  };
  const points = yearly.getTimelinePrediction({ start, end, timeFidelity: 3600, offsets });
  const prepared = yearly.subordinateCurve({ start, end, offsets });
  expect(points).toHaveLength(fixture.points.length);
  for (const [i, { time, level }] of points.entries()) {
    expect(level).toBeCloseTo(fixture.points[i].level + 0.4, 9);
    expect(prepared.height(time)).toBeCloseTo(level, 9);
  }
});

test.each(fixture.boundaryConstants)(
  "reports one $name high when its timing shifts across midnight",
  (constant) => {
    const p = createTidePredictor([constant], { nodal: "yearly", prominenceThreshold: 0 });
    const extremes = p.getExtremesPrediction({
      start: new Date(fixture.boundaryStart),
      end: new Date(fixture.boundaryEnd),
    });
    expect(extremes.map(({ high }) => high)).toEqual([true]);
    expect(extremes[0].time.toISOString()).toBe(constant.time);
    expect(extremes[0].level).toBeCloseTo(constant.level, 10);
  },
);

test("matches NOAA's one Kodiak high water at New Year", async () => {
  const station = (await loadStations()).byId("noaa/9457292")!;
  const predictor = createTidePredictor(station.harmonic_constituents, {
    nodeCorrections: "schureman",
    definitions: station.constituent_definitions,
    nodal: "yearly",
    prominenceThreshold: 0,
  });
  const midnight = Date.parse("2032-01-01T00:00:00Z");
  const extremes = predictor.getExtremesPrediction({
    start: new Date(midnight - 15 * 60_000),
    end: new Date(midnight + 15 * 60_000),
  });
  // NOAA CO-OPS station 9457292, hi/lo product in metres above MSL, reports 1.381 m
  // at 00:00 UTC on January 1, 2032. NOAA rounds turning-point times to minutes.
  expect(extremes).toHaveLength(1);
  expect(extremes[0].high).toBe(true);
  expect(Math.abs(extremes[0].time.getTime() - midnight)).toBeLessThan(30_000);
  expect(extremes[0].level).toBeCloseTo(1.381, 3);
});
