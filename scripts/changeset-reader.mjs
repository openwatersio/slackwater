import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { readChangesets } from "@changesets/read";

// The action needs only the package bumps. The CLI needs the original notes
// to render PR links and move the exact files into the prerelease archive.
const originals = new Map();
try {
  for (const { id, releases, metadata, summary } of await readChangesets(".")) {
    if (!metadata) continue;
    const path = `.changeset/${id}.md`;
    if (!lstatSync(path).isFile()) throw new Error(`Expected a regular changeset file: ${path}`);
    const bumps = Object.fromEntries(releases.map(({ name, type }) => [name, type]));
    originals.set(path, readFileSync(path));
    writeFileSync(path, `---\n${JSON.stringify(bumps)}\n---\n\n${summary}\n`);
  }
  execFileSync("git", ["diff", "--binary", "--", ".changeset"], { stdio: "inherit" });
} finally {
  for (const [path, contents] of originals) writeFileSync(path, contents);
}
