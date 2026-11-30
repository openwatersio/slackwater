import { describe, expect, test } from "vitest";
import stored from "../../../fixtures/fit-version.json";
import {
  fitVersionCases,
  fitVersionDifferences,
  mergeRecorded,
  tolerances,
} from "../../../fixtures/generate/fit-version-cases.mjs";
import { fitLimits } from "../src/fit.js";
import * as engine from "../src/index.js";

const REGENERATE =
  "npm run build --workspace @slackwater/engine && node fixtures/generate/gen-fit-version.mjs";

describe("fitVersion", () => {
  // Each case runs once, and records which solvers answered it.
  const solvers = new Map<string, Set<string>>();
  const cases = fitVersionCases(engine).map(({ name, run }) => {
    const seen = new Set<string>();
    fitLimits.solved = (solver) => seen.add(solver);
    try {
      // Through JSON, as the stored results are.
      return { name, result: JSON.parse(JSON.stringify(run())) as unknown };
    } finally {
      fitLimits.solved = undefined;
      solvers.set(name, seen);
    }
  });
  const { differences, added, removed } = fitVersionDifferences(stored.cases, cases);

  test("is raised whenever what fit and selectConstituents return moves", () => {
    if (engine.fitVersion === stored.fitVersion)
      expect(
        differences,
        `Fitted results moved past fixtures/fit-version.json's tolerances: raise fitVersion in packages/engine/src/fit.ts, then run ${REGENERATE}`,
      ).toEqual([]);
    else
      expect(
        engine.fitVersion,
        `fitVersion was raised: run ${REGENERATE} to record its results`,
      ).toBe(stored.fitVersion);
  });

  test("has every case recorded, and no other", () => {
    expect(added, `New cases or entries: run ${REGENERATE}; fitVersion needn't change`).toEqual([]);
    expect(removed, `Cases gone: run ${REGENERATE}; fitVersion needn't change`).toEqual([]);
  });

  test("takes the path each case is for", () => {
    const expected = fitVersionCases(engine).map(({ name, solvers }) => [
      name,
      [...solvers].sort(),
    ]);
    expect(expected.map(([name]) => [name, [...solvers.get(name as string)!].sort()])).toEqual(
      expected,
    );
  });

  test("keeps the tolerances the fixture was written with", () => {
    expect(stored.tolerances).toEqual(tolerances);
  });

  test("ignores the phase of a line fitted at no amplitude", () => {
    const at = (phase: number) => [{ name: "a", result: { amplitude: 1e-17, phase } }];
    expect(fitVersionDifferences(at(172), at(31)).differences).toEqual([]);
  });

  test("records what a case adds and keeps what it recorded", () => {
    const recorded = [{ name: "iho", lines: { M2: { cos: [1] } }, kept: [{ amplitude: 1 }] }];
    const current = [
      {
        name: "iho",
        lines: { M2: { cos: [1.0000000001] }, X: { cos: [2] } },
        kept: [{ amplitude: 1, snr: 3 }],
      },
    ];
    expect(mergeRecorded(recorded, current)).toEqual([
      {
        name: "iho",
        lines: { M2: { cos: [1] }, X: { cos: [2] } },
        kept: [{ amplitude: 1, snr: 3 }],
      },
    ]);
  });

  test("reports a change past each tolerance, and none within it", () => {
    const base = [
      { name: "a", result: { amplitude: 1, phase: 359.9999995, snr: 100, phaseInterval: 400 } },
    ];
    const moved = (result: object) => fitVersionDifferences(base, [{ name: "a", result }]);
    const within = {
      amplitude: 1 + 5e-10,
      phase: 0.0000003,
      snr: 100 * (1 + 5e-7),
      phaseInterval: 400,
    };
    expect(moved(within)).toEqual({ differences: [], added: [], removed: [] });
    for (const [key, value] of [
      ["amplitude", 1 + 2e-9],
      ["phase", 0.000002],
      ["snr", 100 * (1 + 2e-6)],
      ["phaseInterval", 40],
    ] as const)
      expect(moved({ ...within, [key]: value }).differences, key).toHaveLength(1);
    expect(fitVersionDifferences(base, []).removed).toEqual(["a"]);
    expect(fitVersionDifferences([], base).added).toEqual(["a"]);
    expect(moved({ ...within, extra: 1 }).added).toEqual(["a.extra"]);
    const { amplitude: _, ...without } = within;
    expect(moved(without).differences).toEqual(["a.amplitude: 1 → undefined"]);
  });
});
