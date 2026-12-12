import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readChangesets } from "@changesets/read";
import { shellStep } from "./workflow-step.mjs";

const root = join(import.meta.dirname, "..");
const read = (path) => readFileSync(path, "utf8");

test("every release note has a destination, including in npm pre mode", async () => {
  for (const { id, releases, summary } of await readChangesets(root)) {
    if (summary)
      assert.ok(
        releases.length,
        `Empty frontmatter in .changeset/${id}.md. For Swift or Kotlin use npm run changeset:native`,
      );
  }
  for (const { id, releases, summary } of await readChangesets(join(root, "native"))) {
    const file = `native/.changeset/${id}.md`;
    assert.ok(summary, file);
    assert.equal(releases.length, 1, file);
    assert.equal(releases[0].name, "@slackwater/native", file);
    assert.match(releases[0].type, /^(major|minor|patch)$/, file);
  }
});

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "slackwater-native-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const write = (path, data) => writeFileSync(join(cwd, path), data);
  const run = (command, ...args) => execFileSync(command, args, { cwd, encoding: "utf8" });
  const notes = (tag) =>
    spawnSync(process.execPath, [join(root, "scripts/native-notes.mjs"), tag], {
      cwd,
      encoding: "utf8",
    });
  mkdirSync(join(cwd, "native/.changeset"), { recursive: true });
  mkdirSync(join(cwd, ".changeset"));
  symlinkSync(join(root, "node_modules"), join(cwd, "node_modules"), "dir");
  for (const path of [
    "package.json",
    "package-lock.json",
    ".changeset/config.json",
    "native/package.json",
    "native/package-lock.json",
    "native/.changeset/config.json",
  ])
    copyFileSync(join(root, path), join(cwd, path));
  write(".changeset/pre.json", '{"mode":"pre","tag":"beta"}');
  write(".changeset/engine.md", '---\n"@slackwater/engine": minor\n---\n\nOnly in npm.\n');
  const manifest = JSON.parse(read(join(cwd, "native/package.json")));
  write("native/package.json", JSON.stringify({ ...manifest, version: "1.0.0" }));
  write("native/CHANGELOG.md", "# Swift and Kotlin\n\n## 1.0.0\n\nEarlier release.\n");
  run("git", "init", "-b", "main");
  run("git", "add", "native", ".changeset", "package.json", "package-lock.json");
  run("git", "-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-m", "Base");
  return { cwd, notes, run, write };
}

test("Changesets versions both engines together without consuming npm betas", (t) => {
  const { cwd, notes, run } = fixture(t);
  for (const [bump, message] of [
    ["patch", "Fix Swift."],
    ["major", "Refit saved models.\n\nClear the cache."],
  ])
    run(
      "npm",
      "run",
      "changeset:native",
      "--",
      "add",
      `--${bump}`,
      "@slackwater/native",
      "-m",
      message,
    );
  assert.match(notes("v1.0.0").stderr, /Pending changesets/);
  run("npm", "run", "version:native");
  assert.equal(run("git", "status", "--porcelain", "--", ".changeset", "package*.json"), "");
  assert.equal(JSON.parse(read(join(cwd, "native/package-lock.json"))).version, "2.0.0");
  const result = notes("v2.0.0");
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stdout,
    /Major Changes[\s\S]*Refit saved models\.[\s\S]*Clear the cache\.[\s\S]*Patch Changes[\s\S]*Fix Swift\./,
  );
  assert.doesNotMatch(result.stdout, /Earlier release|Only in npm/);
  assert.match(read(join(cwd, "native/CHANGELOG.md")), /Earlier release/);
});

test("the tag check uses the same files as Changesets", (t) => {
  const { cwd, write, notes } = fixture(t);
  write("native/.changeset/CLAUDE.md", "Contributor instructions");
  assert.equal(notes("v1.0.0").status, 0);
  mkdirSync(join(cwd, "native/.changeset/pre"));
  write("native/.changeset/pre/late.md", '---\n"@slackwater/native": patch\n---\n\nLate fix.\n');
  assert.match(notes("v1.0.0").stderr, /Pending changesets: pre\/late/);
});

test("the tag must match a stable version with nonempty notes", (t) => {
  const { write, notes } = fixture(t);
  for (const tag of ["v2.0.0", "v1.0.0-beta.1", "1.0.0", "v01.0.0", "v1.0.0+build"])
    assert.match(notes(tag).stderr, /Expected a stable native tag/);
  for (const entry of ["", "## 1.0.0\n\n"]) {
    write("native/CHANGELOG.md", `# Native\n\n${entry}## 0.1.0\n\nOld release.\n`);
    assert.match(notes("v1.0.0").stderr, /Missing 1\.0\.0 release notes/);
  }
});

test("the workflow drafts once and preserves edited drafts and published releases", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "slackwater-draft-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const script = shellStep("swift-release.yml", "Draft the release unless it already exists");
  const mock = `
    gh() {
      if [[ "$1" == api ]]; then
        [[ "$*" == 'api --paginate repos/openwatersio/slackwater/releases?per_page=100 --jq .[].tag_name' ]] || exit 93
        [[ "$TAGS" != fail ]] || exit 92
        echo "$TAGS"
      else
        printf '%s\\n' "$@"
      fi
    }
  `;
  function draft(tags) {
    return spawnSync("bash", ["-e", "-c", mock + script], {
      cwd,
      encoding: "utf8",
      env: {
        GH_REPO: "openwatersio/slackwater",
        GITHUB_REF_NAME: "v2.0.0",
        RUNNER_TEMP: cwd,
        TAGS: tags,
      },
    });
  }
  const first = draft("v2.0.1\n@slackwater/engine@2.0.0");
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(first.stdout.trim().split("\n"), [
    "release",
    "create",
    "v2.0.0",
    "--verify-tag",
    "--draft",
    "--title",
    "Slackwater for Swift and Kotlin@2.0.0",
    "--notes-file",
    "notes.md",
  ]);
  const retry = draft("v1.0.0\nv2.0.0");
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(retry.stdout.trim(), "Keeping existing release for v2.0.0");
  assert.equal(draft("fail").status, 92);
});
