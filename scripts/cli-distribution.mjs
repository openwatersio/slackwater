import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// The runner already has npm's SemVer implementation; tap updates do not install dependencies.
const npmRoot = execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim();
const semver = createRequire(join(npmRoot, "npm/package.json"))("semver");

export function updateFormula(source, candidate) {
  const explicit = source.match(/^\s*version\s+"([^"]+)"\s*$/m)?.[1];
  const fromUrl = source.match(
    /^\s*url\s+"https:\/\/registry\.npmjs\.org\/@slackwater\/cli\/-\/cli-([^"]+)\.tgz"\s*$/m,
  )?.[1];
  const current = explicit ?? fromUrl;
  if (
    !current ||
    !semver.valid(current) ||
    !semver.valid(candidate) ||
    (explicit && fromUrl && explicit !== fromUrl)
  ) {
    throw new Error("Cannot determine matching valid CLI versions for the tap update");
  }
  return semver.gte(candidate, current);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , path, version] = process.argv;
  console.log(updateFormula(readFileSync(path, "utf8"), version) ? "update" : "keep");
}
