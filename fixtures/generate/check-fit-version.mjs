// Checks another build of the engine against fixtures/fit-version.json: whether its results
// on the fixture's cases are within the tolerances, as a release that keeps `fitVersion`
// must be. Give it the build's entry point, such as an unpacked `npm pack`'s dist/index.js:
//   node fixtures/generate/check-fit-version.mjs path/to/package/dist/index.js
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { fitVersionCases, fitVersionDifferences } from "./fit-version-cases.mjs";

const entry = process.argv[2];
if (!entry) throw new Error("give the build's dist/index.js");
const engine = await import(pathToFileURL(entry).href);
const stored = JSON.parse(readFileSync(new URL("../fit-version.json", import.meta.url), "utf8"));
const current = JSON.parse(
  JSON.stringify(fitVersionCases(engine).map(({ name, run }) => ({ name, result: run() }))),
);
const { differences, added, removed } = fitVersionDifferences(stored.cases, current);
console.log(
  `${stored.cases.length} cases recorded at fitVersion ${stored.fitVersion}: ${differences.length} differences past the tolerances, ${added.length} entries the fixture lacks, ${removed.length} recorded cases the cases module no longer has`,
);
for (const line of differences.slice(0, 50)) console.log(line);
// A recorded case that wasn't compared leaves the check incomplete.
process.exitCode = differences.length || removed.length ? 1 : 0;
