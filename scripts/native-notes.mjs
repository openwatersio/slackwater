import { lstatSync } from "node:fs";
import { join } from "node:path";
import { readChangesets } from "@changesets/read";
import { prereleaseState, releaseNotes, verifyNativeTag } from "./release.mjs";

export async function nativeChangesets(root) {
  for (const dir of [".changeset", ".changeset/pre"]) {
    const stat = lstatSync(join(root, dir), { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw new Error(`Expected a changeset directory: ${dir}`);
  }
  const ids = new Set();
  const native = [];
  for (const { id, releases, summary } of await readChangesets(root)) {
    const file = `.changeset/${id}.md`;
    if (!lstatSync(join(root, file)).isFile())
      throw new Error(`Expected a regular changeset file: ${file}`);
    const key = id.replace(/^pre\//, "");
    if (ids.has(key)) throw new Error(`Duplicate changeset ID in .changeset/ and pre/: ${key}`);
    ids.add(key);
    if (summary && !releases.length)
      throw new Error(
        `Empty frontmatter in ${file}. For Swift or Kotlin select @slackwater/native`,
      );
    const target = releases.find(({ name }) => name === "@slackwater/native");
    if (!target) continue;
    if (!summary || target.type === "none")
      throw new Error(`Expected a native version bump and summary in ${file}`);
    native.push(id);
  }
  return native;
}

if (import.meta.main) {
  const expected = process.argv[2];
  if (expected === "--check") {
    // Validate before Changesets can rename a duplicate ID over its archived note.
    prereleaseState();
    await nativeChangesets(".");
    process.exit(0);
  }
  const version = verifyNativeTag(expected, process.argv[3] === "--published");

  const ids = await nativeChangesets(".");
  const archived = ids.filter((id) => id.startsWith("pre/"));
  if (!version.includes("-beta.") && archived.length)
    throw new Error(`Pending native changesets: ${archived.join(", ")}`);
  // Changesets arriving after the version PR was cut belong to the next release.
  const queued = ids.filter((id) => !id.startsWith("pre/"));
  if (queued.length)
    console.error(`::warning::Native notes queued for the next version: ${queued.join(", ")}`);
  console.log(releaseNotes({ workspace: "native", version }));
}
