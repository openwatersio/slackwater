import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { publication } from "./release.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const npmCli = join(
  execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(),
  "npm/bin/npm-cli.js",
);

function fixture(t, prerelease = false, series = "1.0.0") {
  const cwd = mkdtempSync(join(tmpdir(), "slackwater-release-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const json = (path, value) => writeFileSync(join(cwd, path), JSON.stringify(value));
  const read = (path) => JSON.parse(readFileSync(join(cwd, path), "utf8"));
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "Release test",
    GIT_AUTHOR_EMAIL: "release@example.com",
    GIT_COMMITTER_NAME: "Release test",
    GIT_COMMITTER_EMAIL: "release@example.com",
  };
  function run(command, args, extraEnv = {}) {
    return spawnSync(command, args, {
      cwd,
      env: { ...env, ...extraEnv },
      encoding: "utf8",
    });
  }
  function git(...args) {
    const r = run("git", args);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout.trim();
  }
  mkdirSync(join(cwd, ".changeset"));
  symlinkSync(join(root, "scripts"), join(cwd, "scripts"), "dir");
  const workspaces = ["packages/engine", "packages/cli", "packages/untouched"];
  json("package.json", { private: true, workspaces });
  json("package-lock.json", { lockfileVersion: 3, packages: {} });
  json(".changeset/config.json", { changelog: false, baseBranch: "main" });
  if (prerelease) json(".changeset/pre.json", { mode: "pre", tag: "beta", changesets: [] });
  for (const path of workspaces) {
    mkdirSync(join(cwd, path), { recursive: true });
    const name = path.split("/").pop();
    json(`${path}/package.json`, {
      name: `@slackwater/${name}`,
      version: prerelease ? `${series}-beta.1` : "1.0.0",
      exports: { ".": "./index.js" },
      files: ["index.js"],
      scripts: { prepack: "exit 91" },
    });
    writeFileSync(join(cwd, path, "index.js"), "export default 1;\n");
  }
  git("init", "-b", "main");
  git("add", ".");
  git("commit", "-m", "Fixture");
  const base = git("rev-parse", "HEAD");
  const version = prerelease ? `${series}-beta.2` : "1.0.1";
  function bump({ stageOnly = false } = {}) {
    for (const path of workspaces.slice(0, 2)) {
      json(`${path}/package.json`, {
        ...read(`${path}/package.json`),
        ...(path === "packages/cli" && { dependencies: { "@slackwater/engine": `^${version}` } }),
        version,
      });
      writeFileSync(
        join(cwd, path, "CHANGELOG.md"),
        `# Changelog\n\n## ${version}\n\nChanged the tides.\n\n## 0.1.0\n\nOld notes.\n`,
      );
    }
    git("add", "packages");
    if (stageOnly) return;
    git("commit", "-m", "Version Packages");
    return git("rev-parse", "HEAD");
  }
  mkdirSync(join(cwd, "bin"));
  json("registry.json", {});
  writeFileSync(
    join(cwd, "registry.mjs"),
    `
import {readFileSync} from 'node:fs';
globalThis.fetch = async (url) => {
  const name = decodeURIComponent(new URL(url).pathname.slice(1));
  const doc = JSON.parse(readFileSync('registry.json'))[name];
  return Response.json(doc ?? {error: "Not found"}, {status: doc ? 200 : 404});
};
`,
  );
  const mock = (command, source) =>
    writeFileSync(join(cwd, "bin", command), `#!${process.execPath}\n` + source, { mode: 0o755 });
  mock(
    "npm",
    `
const fs=require('node:fs'), cp=require('node:child_process'), args=process.argv.slice(2);
if(args[0] !== 'publish') process.exit(cp.spawnSync(process.execPath,[${JSON.stringify(npmCli)},...args],{stdio:'inherit'}).status);
const manifest=JSON.parse(cp.execFileSync('tar',['-xOzf',args[1],'package/package.json']));
fs.appendFileSync('publish.log', JSON.stringify([manifest.name,...args])+'\\n');
if(manifest.name===process.env.FAIL_PACKAGE) process.exit(91);
const docs=JSON.parse(fs.readFileSync('registry.json'));
docs[manifest.name]={name: manifest.name, versions:{[manifest.version]:manifest}, 'dist-tags':{[args.at(-1)]:manifest.version}};
fs.writeFileSync('registry.json',JSON.stringify(docs));
`,
  );
  mock(
    "gh",
    `
const fs=require('node:fs'), args=process.argv.slice(2);
fs.appendFileSync('gh.log',JSON.stringify(args)+'\\n');
if(args[0]==='api') process.stdout.write(fs.existsSync('tags-published')?fs.readFileSync('tags-published'):'');
else if(args[0]==='release') {
 if(fs.readFileSync(0,'utf8')!=='Changed the tides.') process.exit(92);
 fs.appendFileSync('tags-published',args[2]+'\\n');
} else if(args[0]!=='workflow') process.exit(93);
`,
  );
  return {
    cwd,
    run,
    git,
    base,
    bump,
    version,
    json,
    command(operation, extraEnv = {}, range = base) {
      return run(
        process.execPath,
        [
          "--import",
          join(cwd, "registry.mjs"),
          join(root, "scripts/release.mjs"),
          operation,
          range,
          join(cwd, "out"),
        ],
        {
          PATH: [join(cwd, "bin"), env.PATH].join(delimiter),
          GITHUB_REPOSITORY: "openwatersio/slackwater",
          ...extraEnv,
        },
      );
    },
    log(file) {
      return existsSync(join(cwd, file))
        ? readFileSync(join(cwd, file), "utf8").trim().split("\n").map(JSON.parse)
        : [];
    },
  };
}

function success(result) {
  assert.equal(result.status, 0, result.stdout + result.stderr);
}

for (const prerelease of [false, true]) {
  test(`packages and publishes only changed workspaces in order under ${prerelease ? "beta" : "latest"}`, (t) => {
    const f = fixture(t, prerelease);
    const sha = f.bump();
    success(f.command("pack"));
    success(f.command("publish"));
    const calls = f.log("publish.log");
    assert.deepEqual(
      calls.map((args) => args[0]),
      ["@slackwater/engine", "@slackwater/cli"],
    );
    for (const [name, command, file, ...args] of calls) {
      assert.equal(command, "publish");
      assert.deepEqual(args, [
        "--ignore-scripts",
        "--provenance",
        "--access",
        "public",
        "--registry",
        "https://registry.npmjs.org",
        "--tag",
        prerelease ? "beta" : "latest",
      ]);
      const manifest = JSON.parse(execFileSync("tar", ["-xOzf", file, "package/package.json"]));
      assert.deepEqual([manifest.name, manifest.version, manifest.gitHead], [name, f.version, sha]);
    }
    assert.equal(f.git("diff", "--", "packages"), "");
  });
}

test("finishes the original version after main advances and a partial publish", (t) => {
  const f = fixture(t, true);
  const releaseSha = f.bump();
  f.git("init", "--bare", "origin.git");
  f.git("remote", "add", "origin", join(f.cwd, "origin.git"));
  writeFileSync(
    join(f.cwd, ".changeset", "later.md"),
    '---\n"@slackwater/cli": patch\n---\nFuture.\n',
  );
  f.git("add", ".changeset");
  f.git("commit", "-m", "Later change");
  assert.equal(f.command("count", {}, releaseSha).stdout.trim(), "0");
  f.git("push", "origin", "main");
  f.git("checkout", "--detach", releaseSha);
  success(f.command("pack"));
  assert.notEqual(f.command("publish", { FAIL_PACKAGE: "@slackwater/cli" }).status, 0);
  assert.equal(f.git("tag", "--list"), "");
  success(f.command("publish"));
  assert.deepEqual(
    f.log("publish.log").map((call) => call[0]),
    ["@slackwater/engine", "@slackwater/cli", "@slackwater/cli"],
  );
  success(f.command("finalize"));
  success(f.command("finalize"));
  const gh = f.log("gh.log");
  assert.equal(gh.filter((call) => call[0] === "release").length, 2);
  assert.deepEqual(
    gh.filter((call) => call[0] === "workflow"),
    Array(2).fill([
      "workflow",
      "run",
      "build-binaries.yml",
      "--ref",
      "main",
      "-f",
      `tag=@slackwater/cli@${f.version}`,
    ]),
  );
  assert.equal(f.git("rev-parse", `refs/tags/@slackwater/cli@${f.version}`), releaseSha);
});

test("recovers the original version set from a corrected main commit", (t) => {
  const f = fixture(t);
  const versionSha = f.bump();
  const selection = `recover:${versionSha}`;
  writeFileSync(join(f.cwd, "packages/engine/index.js"), "export default 2;\n");
  const other = "packages/untouched/package.json";
  f.json(other, { name: "@slackwater/untouched", version: "2.0.0" });
  f.git("add", "packages");
  f.git("commit", "-m", "Fix the engine and advance a different package");
  const fixedSha = f.git("rev-parse", "HEAD");
  assert.equal(f.command("count", {}, selection).stdout.trim(), "2");
  success(f.command("pack", {}, selection));
  const cli = "@slackwater/cli";
  f.json("registry.json", {
    [cli]: {
      name: cli,
      versions: { [f.version]: { gitHead: versionSha } },
      "dist-tags": {},
    },
  });
  assert.match(f.command("publish", {}, selection).stderr, /different or missing gitHead/);
  assert.deepEqual(f.log("publish.log"), []);
  f.json("registry.json", {});
  success(f.command("publish", {}, selection));
  assert.deepEqual(
    f.log("publish.log").map((call) => call[0]),
    ["@slackwater/engine", cli],
  );
  const published = JSON.parse(readFileSync(join(f.cwd, "registry.json"), "utf8"));
  assert.equal(published["@slackwater/engine"].versions[f.version].gitHead, fixedSha);
});

test("a later CLI release waits for the tested engine, and recovery skips the superseded CLI", (t) => {
  const f = fixture(t);
  const versionSha = f.bump();
  const engine = "@slackwater/engine";
  const cli = "@slackwater/cli";
  const selection = `recover:${versionSha}`;
  const path = "packages/cli/package.json";
  f.json(path, {
    ...JSON.parse(readFileSync(join(f.cwd, path), "utf8")),
    version: "1.0.2",
    dependencies: { [engine]: "^1.0.0" },
  });
  writeFileSync(join(f.cwd, "packages/cli/CHANGELOG.md"), "## 1.0.2\n\nChanged the tides.\n");
  f.git("add", "packages");
  f.git("commit", "-m", "Advance the CLI alone");
  const cliSha = f.git("rev-parse", "HEAD");
  f.json("registry.json", {
    [engine]: {
      name: engine,
      versions: { "1.0.0": { name: engine, version: "1.0.0", gitHead: f.base } },
      "dist-tags": { latest: "1.0.0" },
    },
  });
  success(f.command("pack", {}, versionSha));
  assert.match(
    f.command("publish", {}, versionSha).stderr,
    /needs @slackwater\/engine@1\.0\.1 on npm/,
  );
  assert.deepEqual(f.log("publish.log"), []);

  const count = f.command("count", {}, selection);
  success(count);
  assert.equal(count.stdout.trim(), "1");
  assert.match(count.stderr, /Skipping superseded @slackwater\/cli@1\.0\.1/);
  success(f.command("pack", {}, selection));
  success(f.command("publish", {}, selection));
  success(f.command("publish", {}, versionSha));
  assert.deepEqual(
    f.log("publish.log").map((args) => args[0]),
    [engine, cli],
  );
  const registry = JSON.parse(readFileSync(join(f.cwd, "registry.json"), "utf8"));
  assert.equal(registry[engine].versions[f.version].gitHead, cliSha);
  assert.equal(registry[cli].versions["1.0.2"].gitHead, cliSha);

  f.json("packages/engine/package.json", { name: engine, version: "2.0.0" });
  f.git("add", "packages");
  f.git("commit", "-m", "Supersede the remaining package");
  const empty = f.command("count", {}, selection);
  assert.notEqual(empty.status, 0);
  assert.match(empty.stderr, /No current package versions remain/);
});

test("refuses mismatched registry provenance and pre-existing Git tags before publishing", (t) => {
  const f = fixture(t);
  f.bump();
  success(f.command("pack"));
  const name = "@slackwater/cli";
  f.json("registry.json", {
    [name]: {
      name,
      versions: { [f.version]: { gitHead: f.base } },
      "dist-tags": {},
    },
  });
  assert.match(f.command("publish").stderr, /different or missing gitHead/);
  assert.deepEqual(f.log("publish.log"), []);
  f.git("tag", `${name}@${f.version}`, f.base);
  assert.match(f.command("publish").stderr, /already points to another commit/);
  assert.deepEqual(f.log("publish.log"), []);
});

test("validates packed entry points before uploading", (t) => {
  const f = fixture(t);
  f.bump();
  rmSync(join(f.cwd, "packages/cli/index.js"));
  assert.match(f.command("pack").stderr, /Missing package entry/);
});

test("fails closed on registry lookup errors and preserves a newer npm channel", async () => {
  const pkg = {
    name: "@slackwater/engine",
    version: "1.0.0-beta.2",
    tag: "@slackwater/engine@1.0.0-beta.2",
  };
  const doc = {
    name: pkg.name,
    versions: {},
    "dist-tags": { beta: "1.0.0-beta.10" },
  };
  await assert.rejects(
    publication(pkg, "sha", "beta", () => Response.json({}, { status: 404 })),
    /Unexpected registry 404/,
  );
  await assert.rejects(
    publication(pkg, "sha", "beta", () => Response.json({ ...doc, versions: [] })),
    /Invalid registry metadata/,
  );
  for (const status of [401, 429, 503])
    await assert.rejects(
      publication(pkg, "sha", "beta", () => Response.json({}, { status })),
      new RegExp(String(status)),
    );
  await assert.rejects(
    publication(pkg, "sha", "beta", () => Response.json({})),
    /Invalid registry metadata/,
  );
  await assert.rejects(
    publication(pkg, "sha", "beta", () =>
      Response.json({ ...doc, versions: { [pkg.version]: {} } }),
    ),
    /missing gitHead/,
  );
  assert.equal(await publication(pkg, "sha", "beta", () => Response.json(doc)), "backfill");
});

test("versions pending prereleases once and refreshes the lockfile", (t) => {
  const f = fixture(t, true);
  const json = (path) => JSON.parse(readFileSync(join(f.cwd, path), "utf8"));
  const manifest = json("package.json");
  manifest.scripts = {
    version: JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts.version,
  };
  writeFileSync(join(f.cwd, "package.json"), JSON.stringify(manifest));
  writeFileSync(
    join(f.cwd, ".changeset/pre.json"),
    JSON.stringify({
      mode: "pre",
      tag: "beta",
      changesets: ["released"],
      initialVersions: {
        "@slackwater/engine": "1.0.0-beta.0",
        "@slackwater/cli": "1.0.0-beta.0",
      },
    }),
  );
  writeFileSync(
    join(f.cwd, ".changeset/released.md"),
    '---\n"@slackwater/engine": patch\n---\nAlready released.\n',
  );
  writeFileSync(
    join(f.cwd, ".changeset/pending.md"),
    '---\n"@slackwater/cli": patch\n---\nNext release.\n',
  );
  const migration = f.run(process.execPath, [
    join(root, "node_modules/@changesets/cli/bin.js"),
    "status",
  ]);
  assert.equal(migration.status, 0, migration.stdout + migration.stderr);
  const result = f.run("npm", ["run", "version"], {
    PATH: [join(root, "node_modules/.bin"), process.env.PATH].join(delimiter),
    npm_config_offline: "true",
    npm_config_audit: "false",
    npm_config_fund: "false",
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(json("packages/engine/package.json").version, "1.0.0-beta.1");
  assert.equal(json("packages/cli/package.json").version, "1.0.0-beta.2");
  assert.equal(json("package-lock.json").packages["packages/cli"].version, "1.0.0-beta.2");
  assert.ok(existsSync(join(f.cwd, ".changeset/pre/released.md")));
  assert.ok(existsSync(join(f.cwd, ".changeset/pre/pending.md")));
  assert.equal(existsSync(join(f.cwd, ".changeset/pending.md")), false);
});

function addNative(f, version, isPrivate = true) {
  const manifest = JSON.parse(readFileSync(join(f.cwd, "package.json"), "utf8"));
  if (!manifest.workspaces.includes("native")) manifest.workspaces.push("native");
  f.json("package.json", manifest);
  mkdirSync(join(f.cwd, "native"), { recursive: true });
  f.json("native/package.json", { name: "@slackwater/native", version, private: isPrivate });
  writeFileSync(join(f.cwd, "native/CHANGELOG.md"), `## ${version}\n\nNative changes.\n`);
  f.git("add", "native", "package.json", ".changeset");
  f.git("commit", "-m", "Version native engines");
  return f.git("rev-parse", "HEAD");
}

test("a native-only beta publishes no tarball and can recover its exact tag", (t) => {
  const f = fixture(t, true, "2.0.0");
  const sha = addNative(f, "2.0.0-beta.0");
  const plan = f.command("plan");
  success(plan);
  assert.equal(plan.stdout.trim(), "count=0\nnative_tag=v2.0.0-beta.0");
  f.git("init", "--bare", "origin.git");
  f.git("remote", "add", "origin", join(f.cwd, "origin.git"));
  const recover = `recover:${sha}`;
  success(f.command("publish", {}, recover));
  success(f.command("finalize", {}, recover));
  success(f.command("finalize", {}, recover));
  assert.equal(f.git("tag", "--list"), "v2.0.0-beta.0");
  assert.equal(f.git("rev-parse", "v2.0.0-beta.0"), sha);
  assert.deepEqual(f.log("publish.log"), []);
  assert.deepEqual(f.log("gh.log"), []);
});

test("joint releases tag the tested commit and only publish the public packages to npm", (t) => {
  const f = fixture(t);
  f.bump();
  const sha = addNative(f, f.version);
  f.git("init", "--bare", "origin.git");
  f.git("remote", "add", "origin", join(f.cwd, "origin.git"));
  const plan = f.command("plan");
  success(plan);
  assert.equal(plan.stdout.trim(), `count=2\nnative_tag=v${f.version}`);
  success(f.command("pack"));
  success(f.command("publish"));
  success(f.command("finalize"));
  const names = ["@slackwater/engine", "@slackwater/cli"];
  assert.deepEqual(
    f.log("publish.log").map(([name]) => name),
    names,
  );
  const tags = names.map((name) => `${name}@${f.version}`);
  assert.deepEqual(
    f
      .log("gh.log")
      .filter(([cmd]) => cmd === "release")
      .map((args) => args[2]),
    tags,
  );
  assert.equal(
    f.git("ls-remote", "--tags", "origin"),
    [...tags, `v${f.version}`]
      .sort()
      .map((tag) => `${sha}\trefs/tags/${tag}`)
      .join("\n"),
  );
});

test("native version, channel, privacy and tags are checked before publishing", (t) => {
  const f = fixture(t, true, "2.0.0");
  f.bump();
  addNative(f, "2.0.0-beta.0", false);
  assert.match(f.command("plan").stderr, /must remain private/);
  for (const version of ["2.0.0", "2.0.0-rc.0", "2.0.0-beta.x", "2.0.0-beta.1.extra"]) {
    addNative(f, version);
    assert.match(f.command("plan").stderr, /Expected a beta\.N/);
  }
  addNative(f, "2.0.0-beta.0");
  f.git("tag", "v2.0.0-beta.0", f.base);
  assert.match(f.command("publish").stderr, /already points to another commit/);
  assert.deepEqual(f.log("publish.log"), []);
  rmSync(join(f.cwd, ".changeset/pre.json"));
  addNative(f, "2.0.0-beta.1");
  assert.match(f.command("plan").stderr, /Expected a stable/);
});

test("an npm package cannot leave the shared beta early or be left behind at pre exit", (t) => {
  const f = fixture(t, true, "2.0.0");
  const beta = addNative(f, "2.0.0-beta.0");
  for (const version of ["2.0.0", "2.1.0-beta.0", "2.0.0-rc.1"]) {
    f.json("packages/engine/package.json", { name: "@slackwater/engine", version });
    f.git("commit", "-am", "Change just the engine");
    assert.match(
      f.command("plan", {}, beta).stderr,
      /@slackwater\/engine must target 2\.0\.0-beta\.N/,
    );
  }
  rmSync(join(f.cwd, ".changeset/pre.json"));
  const partial = addNative(f, "2.0.0");
  assert.match(f.command("plan", {}, beta).stderr, /@slackwater\/engine must target 2\.0\.0/);
  assert.match(
    f.command("plan", {}, `recover:${partial}`).stderr,
    /@slackwater\/engine must target 2\.0\.0/,
  );
  assert.deepEqual(f.log("publish.log"), []);
});

test("entering a later beta leaves stable versions alone and recovery uses the original channel", (t) => {
  const f = fixture(t);
  const stable = addNative(f, "2.0.0");
  f.json(".changeset/pre.json", { mode: "pre", tag: "beta" });
  f.git("add", ".changeset");
  f.git("commit", "-m", "Enter the next beta cycle");
  const enter = f.git("rev-parse", "HEAD");
  const plan = f.command("plan", {}, stable);
  success(plan);
  assert.equal(plan.stdout.trim(), "count=0\nnative_tag=");
  const recover = f.command("plan", {}, `recover:${stable}`);
  success(recover);
  assert.match(recover.stdout, /native_tag=v2\.0\.0$/m);
  addNative(f, "2.1.0-beta.0");
  const next = f.command("plan", {}, enter);
  success(next);
  assert.equal(next.stdout.trim(), "count=0\nnative_tag=v2.1.0-beta.0");
});

test("a late note stays queued while recovery publishes the versioned native and npm releases", (t) => {
  const f = fixture(t, true, "2.0.0");
  f.bump({ stageOnly: true });
  const sha = addNative(f, "2.0.0-beta.0");
  f.git("init", "--bare", "origin.git");
  f.git("remote", "add", "origin", join(f.cwd, "origin.git"));
  writeFileSync(
    join(f.cwd, ".changeset/late.md"),
    '---\n"@slackwater/native": patch\n---\nLate fix.\n',
  );
  f.git("add", ".changeset");
  f.git("commit", "-m", "Fix a native bug during recovery");
  const selection = `recover:${sha}`;
  const check = f.run(process.execPath, [join(root, "scripts/native-notes.mjs"), "v2.0.0-beta.0"]);
  success(check);
  assert.match(check.stderr, /late/);
  assert.equal(check.stdout.trim(), "Native changes.");
  assert.ok(existsSync(join(f.cwd, ".changeset/late.md")));
  success(f.command("pack", {}, selection));
  success(f.command("publish", {}, selection));
  success(f.command("finalize", {}, selection));
  assert.equal(f.log("publish.log").length, 2);
  assert.equal(f.git("tag", "--list", "v*"), "v2.0.0-beta.0");
  assert.equal(f.git("tag", "--list", "@slackwater/*").split("\n").length, 2);
});

test("internal workspaces do not participate in the joint release", (t) => {
  const f = fixture(t, true, "2.0.0");
  const beta = addNative(f, "2.0.0-beta.0");
  const pkg = JSON.parse(readFileSync(join(f.cwd, "package.json"), "utf8"));
  pkg.workspaces.push("examples");
  mkdirSync(join(f.cwd, "examples"));
  f.json("examples/package.json", { name: "examples", private: true, version: "0.0.0" });
  f.json("package.json", pkg);
  f.git("add", "package.json", "examples");
  f.git("commit", "-m", "Add private examples");
  success(f.command("plan", {}, beta));
  const base = f.git("rev-parse", "HEAD");
  addNative(f, "2.0.0-beta.1");
  const plan = f.command("plan", {}, base);
  success(plan);
  assert.equal(plan.stdout.trim(), "count=0\nnative_tag=v2.0.0-beta.1");
});

test("the first native beta keeps missing and private launch packages visible across later commits", (t) => {
  const f = fixture(t, true, "2.0.0");
  addNative(f, "2.0.0-beta.0");
  f.git("tag", "v2.0.0-beta.0");
  f.json("packages/untouched/package.json", {
    name: "@slackwater/untouched",
    version: "2.0.0-beta.1",
    private: true,
  });
  f.git("commit", "-am", "Hide a public participant");
  const hidden = f.git("rev-parse", "HEAD");
  f.git("commit", "--allow-empty", "-m", "Unrelated push");
  assert.match(f.command("plan", {}, hidden).stderr, /untouched is missing or private/);
  f.json("package.json", {
    private: true,
    workspaces: ["packages/engine", "packages/cli", "native"],
  });
  f.git("commit", "-am", "Drop the participant");
  const dropped = f.git("rev-parse", "HEAD");
  f.git("commit", "--allow-empty", "-m", "Another push");
  rmSync(join(f.cwd, ".changeset/pre.json"));
  for (const name of ["engine", "cli"])
    f.json(`packages/${name}/package.json`, { name: `@slackwater/${name}`, version: "2.0.0" });
  f.git("add", "packages");
  const exit = addNative(f, "2.0.0");
  assert.match(f.command("plan", {}, dropped).stderr, /untouched is missing or private/);
  assert.match(f.command("plan", {}, `recover:${exit}`).stderr, /untouched is missing or private/);
});

test("correcting a rejected 2.0 exit publishes the full set, including unchanged versions", (t) => {
  const f = fixture(t, true, "2.0.0");
  const base = addNative(f, "2.0.0-beta.0");
  const change = (name, version, isPrivate = false) =>
    f.json(`packages/${name}/package.json`, {
      name: `@slackwater/${name}`,
      version,
      private: isPrivate,
    });
  rmSync(join(f.cwd, ".changeset/pre.json"));
  change("engine", "2.0.0");
  change("cli", "2.0.0");
  f.git("add", "packages");
  const rejected = addNative(f, "2.0.0");
  assert.match(f.command("plan", {}, base).stderr, /untouched must target 2\.0\.0/);
  change("untouched", "2.0.0");
  f.git("commit", "-am", "Finish promoting the remaining package");
  const complete = f.git("rev-parse", "HEAD");
  for (const selection of [rejected, `recover:${complete}`]) {
    const plan = f.command("plan", {}, selection);
    success(plan);
    assert.equal(plan.stdout.trim(), "count=3\nnative_tag=v2.0.0");
  }
  change("untouched", "2.0.0-beta.1", true);
  f.git("commit", "-am", "Hide a beta from the public release");
  assert.match(f.command("plan", {}, base).stderr, /missing or private/);
  assert.match(f.command("plan", {}, `recover:${complete}`).stderr, /superseded/);
  f.json("package.json", {
    private: true,
    workspaces: ["packages/engine", "packages/cli", "native"],
  });
  f.git("commit", "-am", "Drop the beta workspace");
  assert.match(f.command("plan", {}, base).stderr, /missing or private/);
});

test("one Changesets queue advances affected betas and graduates all seven together", (t) => {
  const f = fixture(t, true);
  const read = (path) => JSON.parse(readFileSync(join(f.cwd, path), "utf8"));
  const { workspaces, scripts } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const config = JSON.parse(readFileSync(join(root, ".changeset/config.json"), "utf8"));
  f.json("package.json", { private: true, workspaces, scripts: { version: scripts.version } });
  f.json(".changeset/config.json", { ...config, changelog: "@changesets/cli/changelog" });
  const env = {
    PATH: [join(root, "node_modules/.bin"), process.env.PATH].join(delimiter),
    npm_config_offline: "true",
    npm_config_audit: "false",
    npm_config_fund: "false",
  };
  const beta = "2.0.0-beta.0";
  for (const dir of workspaces) {
    const { name, private: isPrivate } = JSON.parse(
      readFileSync(join(root, dir, "package.json"), "utf8"),
    );
    mkdirSync(join(f.cwd, dir), { recursive: true });
    f.json(`${dir}/package.json`, {
      name,
      private: isPrivate,
      version: beta,
      ...(name === "slackwater" && { dependencies: { "@slackwater/engine": `^${beta}` } }),
    });
  }
  const note = (id, targets, summary) =>
    writeFileSync(
      join(f.cwd, `.changeset/${id}.md`),
      `---\n${targets.map((name) => `"${name}": patch`).join("\n")}\n---\n\n${summary}\n`,
    );
  const version = () => success(f.run("npm", ["run", "version"], env));
  const native = "@slackwater/native";
  note("native", [native], "Fix Swift.");
  version();
  assert.equal(read("native/package.json").version, "2.0.0-beta.1");
  assert.equal(read("packages/engine/package.json").version, beta);
  note("shared", [native, "@slackwater/engine"], "Refit saved models.");
  version();
  assert.equal(read("native/package.json").version, "2.0.0-beta.2");
  assert.equal(read("packages/engine/package.json").version, "2.0.0-beta.1");
  success(f.run("changeset", ["pre", "exit"], env));
  version();
  assert.equal(existsSync(join(f.cwd, ".changeset/pre.json")), false);
  for (const dir of workspaces) {
    assert.equal(read(`${dir}/package.json`).version, "2.0.0", dir);
    assert.equal(read("package-lock.json").packages[dir].version, "2.0.0", dir);
  }
  assert.equal(
    read("packages/slackwater/package.json").dependencies["@slackwater/engine"],
    "^2.0.0",
  );
  const stable = readFileSync(join(f.cwd, "native/CHANGELOG.md"), "utf8").split("## 2.0.0-beta")[0];
  assert.match(stable, /## 2\.0\.0\n/);
  assert.equal(stable.match(/Fix Swift\./g)?.length, 1);
  assert.equal(stable.match(/Refit saved models\./g)?.length, 1);
});
