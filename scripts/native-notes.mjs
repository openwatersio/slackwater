import { readFileSync } from "node:fs";
import { readChangesets } from "@changesets/read";
import { nativeTag, releaseNotes } from "./release.mjs";

export async function nativeChangesets(root) {
  const ids = new Set();
  const native = [];
  for (const { id, releases, summary } of await readChangesets(root)) {
    const file = `.changeset/${id}.md`;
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
  const { version } = JSON.parse(readFileSync("native/package.json", "utf8"));
  const expected = nativeTag(version);
  if (process.argv[2] !== expected) throw new Error(`Expected native tag ${expected}`);

  // Beta notes stay under pre/ until Changesets collects them into the stable release.
  const pending = (await nativeChangesets(".")).filter(
    (id) => !version.includes("-beta.") || !id.startsWith("pre/"),
  );
  if (pending.length) throw new Error(`Pending native changesets: ${pending.join(", ")}`);
  console.log(releaseNotes({ workspace: "native", version }));
}
