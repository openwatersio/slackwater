import { expect, test } from "vitest";
import { astro, constituents, createTidePredictor } from "../src/index.js";
import { schureman } from "../src/node-corrections/index.js";
import fixture from "../../../fixtures/yearly-tide-prediction.json";

const { constants } = fixture;
const start = new Date(fixture.points[0].time);
const end = new Date(fixture.points.at(-1)!.time);
const yearly = createTidePredictor(constants, { nodeCorrections: "schureman", nodal: "yearly" });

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
