import { describe, expect, test } from "vitest";
import stored from "../../../fixtures/fit-version.json";
import {
  fitVersionCases,
  fitVersionDifferences,
  tolerances,
} from "../../../fixtures/generate/fit-version-cases.mjs";
import * as engine from "../src/index.js";

describe("fitVersion", () => {
  test("is raised whenever what fit and selectConstituents return moves", () => {
    const differences = fitVersionDifferences(stored.cases, fitVersionCases(engine));
    if (engine.fitVersion === stored.fitVersion)
      expect(
        differences,
        "Fitted results moved past fixtures/fit-version.json's tolerances: raise fitVersion in packages/engine/src/fit.ts, then run npm run build --workspace @slackwater/engine && node fixtures/generate/gen-fit-version.mjs",
      ).toEqual([]);
    else
      expect(
        engine.fitVersion,
        "fitVersion was raised: run npm run build --workspace @slackwater/engine && node fixtures/generate/gen-fit-version.mjs to record its results",
      ).toBe(stored.fitVersion);
  }, 30_000);

  test("keeps the tolerances the fixture was written with", () => {
    expect(stored.tolerances).toEqual(tolerances);
  });
});
