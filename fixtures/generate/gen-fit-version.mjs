// Writes fixtures/fit-version.json: what `fit` and `selectConstituents` return for the
// records in fit-version-cases.mjs, under the engine's current `fitVersion`. It reads the
// built package, so build the engine first. Run it after raising `fitVersion`
// (packages/engine/src/fit.ts), never to make the test pass without.
import { fileURLToPath } from "node:url";
import * as engine from "@slackwater/engine";
import { fitVersionCases, tolerances } from "./fit-version-cases.mjs";
import { writeJSON } from "./write.mjs";

writeJSON(fileURLToPath(new URL("../fit-version.json", import.meta.url)), {
  source:
    "fit-version-cases.mjs, fitted by the engine; packages/engine/test/fit-version.test.ts compares within the tolerances",
  fitVersion: engine.fitVersion,
  tolerances,
  cases: fitVersionCases(engine),
});
