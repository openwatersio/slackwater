// Writes fixtures/fit-version.json: what `fit` and `selectConstituents` return for the
// cases in fit-version-cases.mjs, under the engine's current `fitVersion`. It reads the
// built package, so build the engine first. Under a raised `fitVersion` it records every
// case afresh. Under the same one it adds new cases and entries and drops removed cases,
// keeps the recorded results of the rest, and refuses to write if any has moved past the
// tolerances: that takes a raise.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as engine from "@slackwater/engine";
import {
  fitVersionCases,
  fitVersionDifferences,
  mergeRecorded,
  tolerances,
} from "./fit-version-cases.mjs";
import { writeGenerated } from "./write.mjs";

const path = fileURLToPath(new URL("../fit-version.json", import.meta.url));
// Through JSON, as the stored results are.
const current = JSON.parse(
  JSON.stringify(fitVersionCases(engine).map(({ name, run }) => ({ name, result: run() }))),
);
const stored = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
let cases = current;
if (stored?.fitVersion === engine.fitVersion) {
  const { differences } = fitVersionDifferences(stored.cases, current);
  if (differences.length)
    throw new Error(
      `Results moved without a raise of fitVersion:\n${differences.slice(0, 20).join("\n")}`,
    );
  const before = new Map(stored.cases.map((c) => [c.name, c.result]));
  cases = current.map(({ name, result }) => ({
    name,
    result: before.has(name) ? mergeRecorded(before.get(name), result) : result,
  }));
}
// One case to a line, so a raise rewrites a line a case rather than every number on its own.
const header = {
  source:
    "fit-version-cases.mjs, fitted by the engine; packages/engine/test/fit-version.test.ts compares within the tolerances",
  fitVersion: engine.fitVersion,
  tolerances,
};
writeGenerated(
  path,
  `${JSON.stringify(header).slice(0, -1)},"cases":[\n${cases.map((c) => JSON.stringify(c)).join(",\n")}\n]}\n`,
);
