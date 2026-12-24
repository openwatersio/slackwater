import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readChangesets } from "@changesets/read";
import { nativeChangesets } from "./native-notes.mjs";
import { shellStep } from "./workflow-step.mjs";

const root = join(import.meta.dirname, "..");

test("all release notes target a workspace and native notes have a bump and summary", async () => {
  const read = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));
  const workspaces = read("package.json").workspaces;
  const names = new Set(workspaces.map((path) => read(`${path}/package.json`).name));
  assert.ok(names.has("@slackwater/native"));
  assert.equal(read("native/package.json").private, true);
  for (const { id, releases } of await readChangesets(root)) {
    for (const { name } of releases)
      assert.ok(names.has(name), `Unknown ${name} in .changeset/${id}.md`);
  }
  await nativeChangesets(root);
});

function temp(t) {
  const cwd = mkdtempSync(join(tmpdir(), "slackwater-native-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return cwd;
}

function fixture(t, version = "2.0.0") {
  const cwd = temp(t);
  const write = (path, data) => writeFileSync(join(cwd, path), data);
  mkdirSync(join(cwd, "native"));
  mkdirSync(join(cwd, ".changeset/pre"), { recursive: true });
  write("package.json", JSON.stringify({ private: true, workspaces: ["native"] }));
  if (version.includes("-beta.")) write(".changeset/pre.json", '{"mode":"pre","tag":"beta"}');
  write(
    "native/package.json",
    JSON.stringify({ name: "@slackwater/native", private: true, version }),
  );
  write(
    "native/CHANGELOG.md",
    `# Native\n\n## ${version}\n\n- Refit saved models.\n\n## 1.0.0\n\nEarlier release.\n`,
  );
  function notes(tag = `v${version}`, ...args) {
    return spawnSync(process.execPath, [join(root, "scripts/native-notes.mjs"), tag, ...args], {
      cwd,
      encoding: "utf8",
    });
  }
  return { cwd, write, notes };
}

const npmNote = '---\n"@slackwater/engine": patch\n---\n\nAn npm fix.\n';
const sharedNote =
  '---\n"@slackwater/native": major\n"@slackwater/engine": major\n---\n\nRefit saved models.\n';

test("empty frontmatter, missing native summaries and duplicate IDs cannot lose notes", async (t) => {
  const { cwd, write } = fixture(t);
  write(".changeset/test.md", "---\n---\n\nA Kotlin fix.\n");
  await assert.rejects(nativeChangesets(cwd), /Empty frontmatter/);
  write(".changeset/test.md", '---\n"@slackwater/native": patch\n---\n');
  await assert.rejects(nativeChangesets(cwd), /native version bump and summary/);
  write(".changeset/test.md", '---\n"@slackwater/native": none\n---\n\nLost.\n');
  await assert.rejects(nativeChangesets(cwd), /native version bump and summary/);
  write(".changeset/test.md", sharedNote);
  write(".changeset/pre/test.md", npmNote);
  await assert.rejects(nativeChangesets(cwd), /Duplicate changeset ID.*test/);
});

test("pending and archived changesets must be regular files", async (t) => {
  for (const directory of [".changeset", ".changeset/pre"]) {
    const { cwd, write } = fixture(t);
    write("note.md", npmNote.replace("patch", "patch\n_: {pr: 632}"));
    symlinkSync(join(cwd, "note.md"), join(cwd, directory, "linked.md"));
    await assert.rejects(nativeChangesets(cwd), /Expected a regular changeset file/);
  }
});

test("changeset directories cannot redirect the archive", async (t) => {
  for (const directory of [".changeset", ".changeset/pre"]) {
    const { cwd, write } = fixture(t);
    write(".changeset/new.md", sharedNote);
    const path = join(cwd, directory);
    renameSync(path, join(cwd, "elsewhere"));
    symlinkSync(join(cwd, "elsewhere"), path, "dir");
    await assert.rejects(nativeChangesets(cwd), /Expected a changeset directory/);
  }
});

test("beta skips consumed changesets while stable rejects unconsumed native history", (t) => {
  for (const version of ["2.0.0-beta.0", "2.0.0"]) {
    const { write, notes } = fixture(t, version);
    write(".changeset/CLAUDE.md", "Contributor instructions");
    write(".changeset/engine.md", npmNote);
    write(".changeset/pre/older.md", npmNote);
    const result = notes();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "- Refit saved models.");
    write(".changeset/late.md", '---\n"@slackwater/native": patch\n---\nNext release.\n');
    const queued = notes();
    assert.equal(queued.status, 0, queued.stderr);
    assert.equal(queued.stdout, result.stdout);
    assert.match(queued.stderr, /late/);
    write(".changeset/pre/done.md", sharedNote);
    if (version.includes("-beta.")) assert.equal(notes().status, 0);
    else assert.match(notes().stderr, /Pending native changesets: pre\/done/);
  }
});

test("manual stable tags cannot bypass the joint promotion", (t) => {
  const { cwd, write, notes } = fixture(t);
  mkdirSync(join(cwd, "engine"));
  write("package.json", JSON.stringify({ private: true, workspaces: ["native", "engine"] }));
  write(
    "engine/package.json",
    JSON.stringify({ name: "@slackwater/engine", version: "2.0.0-beta.4" }),
  );
  assert.match(notes().stderr, /engine must target 2\.0\.0/);
  write("engine/package.json", JSON.stringify({ name: "@slackwater/engine", version: "2.0.0" }));
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", ...args], {
      cwd,
    });
  git("init", "-b", "main");
  git("add", ".");
  git("commit", "-m", "Graduate");
  git("tag", "v2.0.0-beta.0");
  assert.equal(notes("v2.0.0").status, 0);
  assert.notEqual(notes("v2.0.0", "--published").status, 0);
  git("tag", "@slackwater/engine@2.0.0");
  assert.equal(notes("v2.0.0", "--published").status, 0);
  git("commit", "--allow-empty", "-m", "Later commit");
  assert.match(notes("v2.0.0", "--published").stderr, /does not match the joint release commit/);
  write(
    "engine/package.json",
    JSON.stringify({ name: "@slackwater/engine", version: "2.0.0", private: true }),
  );
  git("commit", "-am", "Make a public participant private");
  assert.match(notes("v2.0.0", "--published").stderr, /engine is missing or private/);
  git("commit", "--allow-empty", "-m", "Later manual tag");
  assert.match(notes("v2.0.0", "--published").stderr, /engine is missing or private/);
});

test("the version command validates the marker and note IDs before moving anything", (t) => {
  const { write, notes } = fixture(t, "2.0.0-beta.0");
  write(".changeset/pre/same.md", sharedNote);
  write(".changeset/same.md", npmNote);
  assert.match(notes("--check").stderr, /Duplicate changeset ID/);
  for (const mode of [undefined, "beta"]) {
    write(".changeset/pre.json", JSON.stringify({ tag: "beta", mode }));
    assert.match(notes("--check").stderr, /Invalid Changesets prerelease/);
  }
});

test("the tag must match the manifest and have nonempty notes", (t) => {
  const { write, notes } = fixture(t);
  for (const tag of ["v1.0.0", "v2.0.0-beta.1", "2.0.0", "v02.0.0", "v2.0.0+build"])
    assert.match(notes(tag).stderr, /Expected native tag v2\.0\.0/);
  for (const entry of ["", "## 2.0.0\n\n"]) {
    write("native/CHANGELOG.md", `# Native\n\n${entry}## 1.0.0\n\nOld release.\n`);
    assert.match(notes().stderr, /Missing 2\.0\.0 release notes/);
  }
});

test("the native tag must resolve to this exact commit on main", (t) => {
  const cwd = temp(t);
  const script = shellStep("swift-release.yml", "Verify the tag identifies this commit on main");
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", ...args], {
      cwd,
    });
  const check = (tag) =>
    spawnSync("bash", ["-e", "-c", script], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, NATIVE_TAG: tag },
    });
  git("init", "-b", "main");
  git("commit", "--allow-empty", "-m", "First version");
  git("tag", "-a", "v2.0.0-beta.0", "-m", "First version");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  assert.equal(check("v2.0.0-beta.0").status, 0);
  assert.notEqual(check("v2.0.0").status, 0);
  git("commit", "--allow-empty", "-m", "Stable");
  git("tag", "v2.0.0");
  assert.notEqual(check("v2.0.0").status, 0);
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  assert.match(check("v2.0.0-beta.0").stdout, /another commit/);
  assert.equal(check("v2.0.0").status, 0);
});

test("the workflow marks only betas as prereleases and preserves existing drafts or releases", (t) => {
  const cwd = temp(t);
  const script = shellStep("swift-release.yml", "Publish the release unless it already exists");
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
  function publish(tag, tags) {
    return spawnSync("bash", ["-e", "-c", mock + script], {
      cwd,
      encoding: "utf8",
      env: {
        GH_REPO: "openwatersio/slackwater",
        NATIVE_TAG: tag,
        RUNNER_TEMP: cwd,
        TAGS: tags,
      },
    });
  }
  for (const [tag, flags] of [
    ["v2.0.0-beta.0", ["--prerelease"]],
    ["v2.0.0", []],
  ]) {
    const first = publish(tag, "v2.0.1\n@slackwater/engine@2.0.0");
    assert.equal(first.status, 0, first.stderr);
    assert.deepEqual(first.stdout.trim().split("\n"), [
      "release",
      "create",
      tag,
      "--verify-tag",
      ...flags,
      "--title",
      `Slackwater for Swift and Kotlin@${tag.slice(1)}`,
      "--notes-file",
      "notes.md",
    ]);
    const retry = publish(tag, `v1.0.0\n${tag}`);
    assert.equal(retry.status, 0, retry.stderr);
    assert.equal(retry.stdout.trim(), `Keeping existing release for ${tag}`);
  }
  assert.equal(publish("v2.0.0", "fail").status, 92);
});

test("only a current main commit with a nonempty patch can open a version PR", (t) => {
  const cwd = temp(t);
  const script = shellStep("release.yml", "Check whether main still points to this run");
  const output = join(cwd, "output");
  const sha = "1".repeat(40);
  for (const [head, patch, expected] of [
    [sha, "", ""],
    [sha, "diff", "current=true\n"],
    ["2".repeat(40), "diff", ""],
  ]) {
    writeFileSync(output, "");
    writeFileSync(join(cwd, "version.patch"), patch);
    execFileSync("bash", ["-ec", 'git() { echo "$REMOTE refs/heads/main"; }\n' + script], {
      cwd,
      env: {
        ...process.env,
        RUNNER_TEMP: cwd,
        GITHUB_SHA: sha,
        GITHUB_OUTPUT: output,
        REMOTE: head,
      },
    });
    assert.equal(readFileSync(output, "utf8"), expected);
  }
});

test("the version patch preserves PR metadata in pending and archived notes", (t) => {
  const cwd = temp(t);
  const env = { ...process.env, RUNNER_TEMP: temp(t) };
  const git = (...args) => execFileSync("git", args, { cwd });
  git("init", "-q");
  mkdirSync(join(cwd, ".changeset/pre"), { recursive: true });
  const archived = ".changeset/pre/old.md";
  const pending = ".changeset/new.md";
  const moved = ".changeset/pre/new.md";
  const note = (metadata) =>
    `---\n"@slackwater/native": patch\n${metadata}\n---\n\nKeep this note.\n`;
  const old = note("_:\n  pr: 527\n  author: alice");
  const current = note("_: {commit: abc1234, pr: 632}");
  writeFileSync(join(cwd, archived), old);
  writeFileSync(join(cwd, pending), current);
  git("add", ".changeset");
  writeFileSync(
    join(cwd, "package.json"),
    JSON.stringify({
      private: true,
      scripts: { version: `git mv ${pending} ${moved}` },
    }),
  );
  git("add", "package.json");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=test@example.org",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "-qm",
    "Notes",
  );
  const run = (name) => execFileSync("bash", ["-ec", shellStep("release.yml", name)], { cwd, env });
  run("Generate version patch");
  assert.equal(readFileSync(join(cwd, archived), "utf8"), old);
  assert.equal(readFileSync(join(cwd, moved), "utf8"), current);
  const workflow = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
  const upload = workflow
    .split("- uses: actions/upload-artifact@")
    .find((step) => step.split("if-no-files-found:")[0].includes("name: version-patch"));
  assert.ok(upload?.split("if-no-files-found:")[0].includes("${{ runner.temp }}/version.patch"));
  // The version job starts from a fresh checkout.
  git("mv", moved, pending);
  execFileSync("bash", [join(root, "scripts/apply-version-patch.sh")], { cwd, env });
  assert.equal(readFileSync(join(cwd, archived), "utf8"), old);
  assert.equal(readFileSync(join(cwd, moved), "utf8"), current);
  assert.equal(git("ls-files", "--deleted").toString().trim(), pending);
});
