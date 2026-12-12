import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { updateFormula } from "./cli-distribution.mjs";
import { shellStep } from "./workflow-step.mjs";

const npmFormula = (version) =>
  `  url "https://registry.npmjs.org/@slackwater/cli/-/cli-${version}.tgz"`;
test("Homebrew compares both historical formula formats by SemVer", () => {
  assert.ok(updateFormula('  version "1.0.0-beta.2"', "1.0.0-beta.10"));
  assert.equal(updateFormula(npmFormula("1.0.0-beta.10"), "1.0.0-beta.2"), false);
  assert.equal(updateFormula(npmFormula("1.0.0"), "1.0.0-rc.4"), false);
  assert.ok(updateFormula(npmFormula("1.0.0-rc.4"), "1.0.0"));
  assert.ok(updateFormula(npmFormula("1.0.0+old"), "1.0.0+new"));
  assert.throws(() => updateFormula("class Unknown < Formula", "1.0.0"));
  assert.throws(() => updateFormula(npmFormula("1.0.0") + '\n  version "0.9.0"', "1.0.1"));
});

const script = shellStep("build-binaries.yml", "Reconcile release archives and checksums");

const archives = [
  "slackwater-linux-x64.tar.gz",
  "slackwater-darwin-arm64.tar.gz",
  "slackwater-win-x64.zip",
];
const tag = "@slackwater/cli@1.0.0-beta.11";
test("the installer checks later pages for a stable CLI before using a prerelease", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "slackwater-install-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, "uname"),
    '#!/bin/sh\nif [ "$1" = -s ]; then echo Linux; else echo x86_64; fi\n',
    {
      mode: 0o755,
    },
  );
  writeFileSync(
    join(dir, "curl"),
    `#!${process.execPath}
const { writeFileSync } = require("node:fs");
const args = process.argv.slice(2);
const url = new URL(args.find(arg => arg.startsWith("https://")));
if (url.hostname === "github.com") {
  console.log(url.pathname);
  process.exit(42); // Stop at the first binary download.
}
const page = Number(url.searchParams.get("page") || 1);
if (page > 2 || process.env.SLACKWATER_VERSION) process.exit(43);
const nativeOnly = process.env.SCENARIO === "native";
const stable = nativeOnly || process.env.SCENARIO === "stable";
if (args.includes("-D")) writeFileSync(args[args.indexOf("-D") + 1],
  page === 1 || stable ? 'link: <' + url.origin + url.pathname + '?per_page=100&page=' + (page + 1) + '>; rel="next"\\r\\n' : "");
const cli = (version, prerelease, draft = false) => ({tag_name:"@slackwater/cli@" + version, draft, prerelease});
const releases = page === 1
  ? Array.from({length:100}, (_, i) => ({tag_name:"v2.0.0-beta."+i, draft:false, prerelease:true}))
  : [cli(stable ? "1.0.0" : "2.0.0-beta.0", !stable)];
if (page === 1 && !nativeOnly) {
  releases[0] = cli("3.0.0", false, true);
  releases[1] = cli("2.0.0-beta.1", true);
}
writeFileSync(1, JSON.stringify(releases, null, 2));
if (page === 2 && process.env.SCENARIO === "failure") process.exit(22);
`,
    { mode: 0o755 },
  );
  function install(scenario, expected, version = "") {
    const result = spawnSync("sh", [join(import.meta.dirname, "../install.sh")], {
      cwd: dir,
      encoding: "utf8",
      timeout: 10000,
      env: {
        ...process.env,
        PATH: dir + delimiter + process.env.PATH,
        SLACKWATER_VERSION: version,
        SLACKWATER_INSTALL_DIR: dir,
        SCENARIO: scenario,
      },
    });
    assert.equal(result.status, expected ? 42 : 22, result.stdout + result.stderr);
    if (expected)
      assert.ok(
        result.stdout.includes(`/download/@slackwater/cli@${expected}/${archives[0]}`),
        result.stdout,
      );
    else assert.equal(result.stdout, "");
  }
  install("native", "1.0.0");
  install("stable", "1.0.0");
  install("beta", "2.0.0-beta.1");
  install("failure", null);
  install("pinned", "1.2.3", "v1.2.3");
});

test("manual distribution resolves the latest published CLI across pages; a release candidate only builds", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "slackwater-tag-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const gh = join(dir, "gh");
  writeFileSync(
    gh,
    `#!${process.execPath}
const assert = require("node:assert/strict");
const args = process.argv.slice(2);
if (args[0] === "api") {
  assert.deepEqual(args, ["api","--paginate","--slurp","repos/openwatersio/slackwater/releases?per_page=100"]);
  console.log(JSON.stringify([
    [{tag_name:"@slackwater/cli@2.0.0",draft:true,published_at:"2026-11-30"},{tag_name:"@slackwater/cli@0.1.0",draft:false,published_at:"2026-04-01"}],
    [{tag_name:"@slackwater/engine@2.0.0",draft:false,published_at:"2026-11-30"},{tag_name:${JSON.stringify(tag)},draft:false,published_at:"2026-10-01"}],
  ]));
} else {
  assert.equal(args[2], ${JSON.stringify(tag)});
  console.log(JSON.stringify({tagName: args[2], isDraft:false, assets:process.env.MOCK_CHECKSUM ? [{name:"checksums.txt",state:"uploaded"}] : []}));
}
`,
    { mode: 0o755 },
  );
  const output = join(dir, "output");
  const resolveTag = shellStep("build-binaries.yml", "Resolve tag");
  function resolve(candidate, expected = 0, inputs = {}) {
    writeFileSync(output, "");
    const result = spawnSync("bash", ["-eo", "pipefail", "-c", resolveTag], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: dir + delimiter + process.env.PATH,
        CANDIDATE: candidate,
        DISPATCH_TAG: "",
        ARCHIVE_RUN: "",
        MOCK_CHECKSUM: "",
        ...inputs,
        GITHUB_EVENT_NAME: "workflow_dispatch",
        GITHUB_REF: "refs/heads/main",
        GITHUB_OUTPUT: output,
        GITHUB_REPOSITORY: "openwatersio/slackwater",
      },
    });
    assert.equal(result.status, expected, result.stdout + result.stderr);
    return expected ? result.stdout : readFileSync(output, "utf8").trim().split("\n");
  }
  assert.deepEqual(resolve(""), [`tag=${tag}`, "should_release=true", "needs_binaries=true"]);
  assert.deepEqual(
    resolve("", 0, { DISPATCH_TAG: tag, ARCHIVE_RUN: "123", MOCK_CHECKSUM: "yes" }),
    [`tag=${tag}`, "should_release=true", "needs_binaries=false"],
  );
  assert.match(
    resolve("", 1, { DISPATCH_TAG: tag, ARCHIVE_RUN: "bad" }),
    /requires a numeric run ID/,
  );
  assert.match(resolve("", 1, { ARCHIVE_RUN: "123" }), /an explicit release tag/);
  assert.match(
    resolve("", 1, { DISPATCH_TAG: tag, ARCHIVE_RUN: "123" }),
    /existing published checksum manifest/,
  );
  writeFileSync(gh, "#!/bin/sh\necho '[[]]'\n");
  assert.match(resolve("", 1), /A published CLI release tag is required/);
  writeFileSync(gh, "#!/bin/sh\nexit 72\n");
  assert.deepEqual(resolve("true"), ["should_release=false", "needs_binaries=true"]);
});

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "slackwater-cli-assets-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ["bin", "remote", "built"]) mkdirSync(join(dir, name));
  for (const name of archives) writeFileSync(join(dir, "built", name), "build " + name);
  writeFileSync(
    join(dir, "bin", "gh"),
    `#!${process.execPath}
const {copyFileSync, readFileSync, readdirSync, constants} = require("node:fs");
const {createHash}=require("node:crypto");
const {basename,join} = require("node:path");
const [cmd,operation,tag,...args]=process.argv.slice(2);
if (cmd !== "release" || tag !== process.env.TAG || args[args.indexOf("--repo")+1] !== process.env.GITHUB_REPOSITORY) process.exit(50);
if (operation==="view") console.log(JSON.stringify({assets:readdirSync("remote").map(name=>{
  const data=readFileSync(join("remote",name));
  return {name,state:"uploaded",size:data.length,digest:name.includes("linux")?null:"sha256:"+createHash("sha256").update(data).digest("hex")};
})}));
else if (operation==="download") {
  const file=args[args.indexOf("--pattern")+1];
  copyFileSync(join("remote",file),join(args[args.indexOf("--dir")+1],file));
} else if (operation==="upload") {
  const file=args.at(-1);
  copyFileSync(file,join("remote",basename(file)),constants.COPYFILE_EXCL);
} else process.exit(51);
`,
    { mode: 0o755 },
  );
  const run = (archiveRun = "") => {
    rmSync(join(dir, "published"), { recursive: true, force: true });
    return spawnSync("bash", ["-eo", "pipefail", "-c", script], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: join(dir, "bin") + delimiter + process.env.PATH,
        TAG: tag,
        ARCHIVE_RUN: archiveRun,
        GITHUB_REPOSITORY: "openwatersio/slackwater",
      },
    });
  };
  return { dir, run };
}

test("a partial exact-tag repair keeps published bytes and works again without build artifacts", (t) => {
  const { dir, run } = fixture(t);
  writeFileSync(join(dir, "remote", archives[0]), "previously released bytes");
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const manifest = readFileSync(join(dir, "remote", "checksums.txt"), "utf8");
  assert.equal(manifest.trim().split("\n").length, 3);
  assert.deepEqual(readdirSync(join(dir, "remote")).sort(), ["checksums.txt", ...archives].sort());
  assert.equal(readFileSync(join(dir, "remote", archives[0]), "utf8"), "previously released bytes");
  rmSync(join(dir, "built"), { recursive: true });
  const retry = run();
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(readFileSync(join(dir, "remote", "checksums.txt"), "utf8"), manifest);
});

test("a missing archive can only be repaired if it matches an existing manifest", (t) => {
  const { dir, run } = fixture(t);
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const path = join(dir, "remote", archives[0]);
  rmSync(path);
  writeFileSync(join(dir, "built", archives[0]), "different bytes");
  assert.notEqual(run().status, 0);
  assert.equal(readdirSync(join(dir, "remote")).includes(archives[0]), false);
  writeFileSync(join(dir, "built", archives[0]), "build " + archives[0]);
  const repair = run();
  assert.equal(repair.status, 0, repair.stderr);
});

test("retained archive recovery requires the original published manifest", (t) => {
  const { dir, run } = fixture(t);
  const rejected = run("123");
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stdout, /require an existing published checksum manifest/);
  assert.deepEqual(readdirSync(join(dir, "remote")), []);

  assert.equal(run().status, 0);
  const original = readFileSync(join(dir, "remote", "checksums.txt"), "utf8");
  rmSync(join(dir, "remote", archives[0]));
  const repaired = run("123");
  assert.equal(repaired.status, 0, repaired.stderr);
  assert.equal(readFileSync(join(dir, "remote", archives[0]), "utf8"), "build " + archives[0]);
  assert.equal(readFileSync(join(dir, "remote", "checksums.txt"), "utf8"), original);
});
