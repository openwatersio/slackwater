import { readFileSync } from "node:fs";
import { readChangesets } from "@changesets/read";
import { releaseNotes } from "./release.mjs";

const tag = process.argv[2];
const { version } = JSON.parse(readFileSync("native/package.json", "utf8"));
if (!/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(tag) || tag !== `v${version}`)
  throw new Error(`Expected a stable native tag matching native/package.json (v${version})`);

const pending = (await readChangesets("native")).map(({ id }) => id);
if (pending.length)
  throw new Error(
    `Run npm run version:native before tagging. Pending changesets: ${pending.join(", ")}`,
  );

console.log(releaseNotes({ workspace: "native", version }));
