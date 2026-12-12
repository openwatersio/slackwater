import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const run = (command, args, options) =>
  execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
    ...options,
  })?.trim();
const git = (...args) => run("git", args);
const registry = "https://registry.npmjs.org";
// Use the publishing toolchain's SemVer rules without installing project dependencies.
const semver = createRequire(join(run("npm", ["root", "-g"]), "npm/package.json"))("semver");
const nativeName = "@slackwater/native";

export function prereleaseState(ref) {
  const path = ".changeset/pre.json";
  if (ref ? !git("ls-tree", "--name-only", ref, path) : !existsSync(path)) return null;
  const state = JSON.parse(ref ? git("show", `${ref}:${path}`) : readFileSync(path, "utf8"));
  if (!["pre", "exit"].includes(state?.mode) || !state.tag)
    throw new Error("Invalid Changesets prerelease marker in .changeset/pre.json");
  return state;
}

function nativeTag(version, channel) {
  const suffix = semver.prerelease(version);
  const beta = suffix?.length === 2 && suffix[0] === "beta" && Number.isInteger(suffix[1]);
  if (
    !version ||
    semver.valid(version) !== version ||
    (channel ? channel !== "beta" || !beta : suffix)
  )
    throw new Error(`Expected a ${channel ? "beta.N" : "stable"} native version, got ${version}`);
  return `v${version}`;
}

// Only the 2.0 launch graduates all ports together. Later releases may be independent.
const jointVersion = "2.0.0";
const participant = (pkg) => pkg && (pkg.name === nativeName || !pkg.private);
const jointBeta = (pkg) => participant(pkg) && pkg.version.startsWith(`${jointVersion}-beta.`);

function verifyJointVersions(current, pre, previous) {
  const expected = pre ? `${jointVersion}-beta.N` : jointVersion;
  const snapshots = [current];
  if (previous) {
    snapshots.push(previous);
    // A rejected removal can be several pushes old. The first beta still
    // records every public package that must graduate with the native ports.
    const firstBeta = `v${jointVersion}-beta.0`;
    if (git("tag", "--list", firstBeta)) snapshots.push(workspacesAt(`refs/tags/${firstBeta}`));
  }
  const required = new Set();
  for (const packages of snapshots)
    for (const pkg of packages.values()) if (participant(pkg)) required.add(pkg.name);
  for (const name of required) {
    const pkg = current.get(name);
    if (!participant(pkg)) throw new Error(`${name} is missing or private in the joint release`);
    const { version } = pkg;
    const actual = pre ? version.replace(/-beta\.\d+$/, "-beta.N") : version;
    if (semver.valid(version) !== version || actual !== expected)
      throw new Error(`${name} must target ${expected}, got ${version}`);
  }
}

function workspacesAt(ref) {
  const read = (file) =>
    JSON.parse(ref ? git("show", `${ref}:${file}`) : readFileSync(file, "utf8"));
  const paths = read("package.json").workspaces;
  return new Map(
    paths.map((workspace) => {
      const manifest = read(`${workspace}/package.json`);
      return [manifest.name, { ...manifest, workspace }];
    }),
  );
}

export function verifyNativeTag(tag, published) {
  const packages = workspacesAt();
  const native = packages.get(nativeName);
  if (!native?.private) throw new Error(`${nativeName} must remain private`);
  const { version } = native;
  const channel = semver.prerelease(version)?.[0];
  const expected = nativeTag(version, channel);
  if (tag !== expected) throw new Error(`Expected native tag ${expected}`);
  // A manual tag can target a commit the main release workflow rejected.
  if (version === jointVersion || jointBeta(native)) {
    const parent = published && git("rev-list", "--parents", "-1", "HEAD").split(" ")[1];
    verifyJointVersions(packages, channel, parent ? workspacesAt(parent) : undefined);
  }
  if (published && version === jointVersion) {
    const sha = git("rev-parse", "HEAD");
    for (const { name, private: isPrivate } of packages.values()) {
      if (isPrivate) continue;
      const npmTag = `${name}@${version}`;
      if (git("rev-parse", "--verify", `refs/tags/${npmTag}^{commit}`) !== sha)
        throw new Error(`${npmTag} does not match the joint release commit`);
    }
  }
  return version;
}

function candidates(selection) {
  const recover = selection?.startsWith("recover:");
  const commit = recover ? selection.slice("recover:".length) : selection;
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error("Expected a full main commit SHA");
  git("merge-base", "--is-ancestor", commit, "HEAD");
  const base = recover ? git("rev-parse", `${commit}^1`) : commit;
  const previous = workspacesAt(base);
  const current = workspacesAt("HEAD");
  const versioned = recover ? workspacesAt(commit) : current;
  const pre = prereleaseState(recover ? commit : "HEAD");
  const native = versioned.get(nativeName);
  if (native && !native.private) throw new Error(`${nativeName} must remain private`);
  if (native && (native.version !== previous.get(nativeName)?.version || jointBeta(native)))
    nativeTag(native.version, pre?.tag);
  const joint = [...previous.values(), ...versioned.values()].some(jointBeta);
  if (joint) verifyJointVersions(versioned, pre, previous);
  // A rejected partial exit may already have updated some manifests. Recheck and
  // select the whole release on the correcting commit, including unchanged versions.
  const graduating = joint && !pre;
  const entries = [];
  for (const { name, version, private: isPrivate } of versioned.values()) {
    const native = name === nativeName;
    const before = previous.get(name);
    if (isPrivate && !native) continue;
    if (!graduating && before && !!before.private === !!isPrivate && before.version === version)
      continue;
    const currentPackage = current.get(name);
    if (
      !currentPackage ||
      !!currentPackage.private !== !!isPrivate ||
      currentPackage.version !== version
    ) {
      if (graduating)
        throw new Error(`Cannot recover superseded ${name}@${version} in the joint release`);
      console.warn(`Skipping superseded ${name}@${version}`);
      continue;
    }
    if (semver.valid(version) !== version)
      throw new Error(`Invalid version for ${name}: ${version}`);
    const tag = native ? `v${version}` : `${name}@${version}`;
    entries.push({ name, version, workspace: currentPackage.workspace, tag });
  }
  if (recover && !entries.length)
    throw new Error("No current package versions remain to recover from this commit");
  return entries;
}

export function releaseNotes({ workspace, version }) {
  const lines = readFileSync(join(workspace, "CHANGELOG.md"), "utf8").split(/\r?\n/);
  const start = lines.indexOf(`## ${version}`);
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  const notes =
    start >= 0 &&
    lines
      .slice(start + 1, end < 0 ? undefined : end)
      .join("\n")
      .trim();
  if (!notes) throw new Error(`Missing ${version} release notes in ${workspace}/CHANGELOG.md`);
  return notes;
}

function archive(dir, { name, version }) {
  return resolve(dir, `${name.replace(/^@/, "").replace("/", "-")}-${version}.tgz`);
}

function validateArchive(file, candidate, sha) {
  const manifest = JSON.parse(run("tar", ["-xOzf", file, "package/package.json"]));
  if (
    manifest.name !== candidate.name ||
    manifest.version !== candidate.version ||
    manifest.gitHead !== sha
  )
    throw new Error(`Archive does not match ${candidate.tag} at ${sha}`);
  const files = new Set(run("tar", ["-tzf", file]).split("\n"));
  function check(target) {
    if (typeof target === "string") {
      if (!files.has(`package/${target.replace(/^\.\//, "")}`))
        throw new Error(`Missing package entry ${target} in ${file}`);
    } else if (target) {
      Object.values(target).forEach(check);
    }
  }
  [manifest.main, manifest.types, manifest.exports, manifest.bin].forEach(check);
  return manifest;
}

function pack(packages, sha, dir) {
  mkdirSync(dir, { recursive: true });
  for (const pkg of packages) {
    releaseNotes(pkg);
    const path = join(pkg.workspace, "package.json");
    const original = readFileSync(path);
    try {
      // npm publish <tarball> uses the manifest inside the archive for registry metadata.
      writeFileSync(
        path,
        JSON.stringify({ ...JSON.parse(original), gitHead: sha }, null, 2) + "\n",
      );
      run("npm", [
        "pack",
        "--workspace",
        pkg.name,
        "--ignore-scripts",
        "--pack-destination",
        resolve(dir),
        "--quiet",
      ]);
    } finally {
      writeFileSync(path, original);
    }
    validateArchive(archive(dir, pkg), pkg, sha);
  }
}

async function registryPackage(name, get = fetch) {
  const response = await get(`${registry}/${encodeURIComponent(name)}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) {
    const missing = await response.json();
    if (missing?.error === "Not found") return null;
    throw new Error(`Unexpected registry 404 for ${name}`);
  }
  if (!response.ok) throw new Error(`Registry lookup for ${name} returned HTTP ${response.status}`);
  const doc = await response.json();
  const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  if (doc?.name !== name || !isRecord(doc.versions) || !isRecord(doc["dist-tags"]))
    throw new Error(`Invalid registry metadata for ${name}`);
  return doc;
}

export async function publication(pkg, sha, channel, get = fetch) {
  const doc = await registryPackage(pkg.name, get);
  if (!doc) return channel;
  if (Object.hasOwn(doc.versions, pkg.version)) {
    if (doc.versions[pkg.version]?.gitHead !== sha)
      throw new Error(`${pkg.tag} is already on npm with a different or missing gitHead`);
    return null;
  }
  const current = doc["dist-tags"][channel];
  return current && semver.gt(current, pkg.version) ? "backfill" : channel;
}

function verifyTags(packages, sha) {
  const existing = new Set(git("tag", "--list").split("\n"));
  for (const { tag } of packages) {
    if (existing.has(tag) && git("rev-parse", `refs/tags/${tag}^{commit}`) !== sha)
      throw new Error(`Tag ${tag} already points to another commit`);
  }
  return existing;
}

async function publish(packages, sha, dir) {
  verifyTags(packages, sha);
  const workspaces = workspacesAt("HEAD");
  const planned = new Set();
  const plan = [];
  for (const pkg of packages) {
    if (pkg.name === nativeName) continue;
    const file = archive(dir, pkg);
    const manifest = validateArchive(file, pkg, sha);
    const channel = String(semver.prerelease(pkg.version)?.[0] ?? "latest");
    const publishChannel = await publication(pkg, sha, channel);
    if (publishChannel) {
      for (const [name, range] of Object.entries(manifest.dependencies ?? {})) {
        const local = workspaces.get(name);
        if (!local) continue;
        const requirement = semver.satisfies(local.version, range) ? local.version : range;
        if (planned.has(`${name}@${requirement}`)) continue;
        const dependency = await registryPackage(name);
        const match = semver.maxSatisfying(Object.keys(dependency?.versions ?? {}), requirement);
        const published = dependency?.versions[match];
        if (!published || published.name !== name || published.version !== match)
          throw new Error(
            `${pkg.tag} needs ${name}@${requirement} on npm or earlier in the publish plan`,
          );
      }
      plan.push({ file, channel: publishChannel });
    }
    planned.add(pkg.tag);
  }
  // The root workspace list orders dependencies before consumers.
  for (const { file, channel } of plan) {
    run(
      "npm",
      [
        "publish",
        file,
        "--ignore-scripts",
        "--provenance",
        "--access",
        "public",
        "--registry",
        registry,
        "--tag",
        channel,
      ],
      { stdio: "inherit" },
    );
  }
}

function finalize(packages, sha) {
  if (!packages.length) return;
  const existing = verifyTags(packages, sha);
  for (const { tag } of packages) {
    if (!existing.has(tag)) git("tag", tag, sha);
  }
  git("push", "--atomic", "origin", ...packages.map(({ tag }) => `refs/tags/${tag}`));
  // The native workflow resolves this exact tag in SwiftPM before creating its release.
  const npm = packages.filter((pkg) => pkg.name !== nativeName);
  if (!npm.length) return;
  const releases = new Set(
    run("gh", [
      "api",
      "--paginate",
      `repos/${process.env.GITHUB_REPOSITORY}/releases`,
      "--jq",
      ".[] | select(.draft == false) | .tag_name",
    ]).split("\n"),
  );
  for (const pkg of npm) {
    if (!releases.has(pkg.tag)) {
      const args = [
        "release",
        "create",
        pkg.tag,
        "--verify-tag",
        "--title",
        pkg.tag,
        "--notes-file",
        "-",
      ];
      if (semver.prerelease(pkg.version)) args.push("--prerelease");
      run("gh", args, { input: releaseNotes(pkg) });
    }
  }
  const cli = packages.find((pkg) => pkg.name === "@slackwater/cli");
  if (cli)
    run("gh", ["workflow", "run", "build-binaries.yml", "--ref", "main", "-f", `tag=${cli.tag}`]);
}

if (import.meta.main) {
  const [operation, selection, dir] = process.argv.slice(2);
  const packages =
    operation === "pack-all"
      ? [...workspacesAt("HEAD").values()].filter((pkg) => !pkg.private)
      : candidates(selection);
  const sha = git("rev-parse", "HEAD");
  const npm = packages.filter((pkg) => pkg.name !== nativeName);
  if (operation === "plan") {
    verifyTags(packages, sha);
    const native = packages.find((pkg) => pkg.name === nativeName);
    console.log(`count=${npm.length}\nnative_tag=${native?.tag ?? ""}`);
  } else if (operation === "count") console.log(npm.length);
  else if (operation === "pack" || operation === "pack-all") pack(npm, sha, dir);
  else if (operation === "publish") await publish(packages, sha, dir);
  else if (operation === "finalize") finalize(packages, sha);
  else throw new Error("Expected plan, count, pack, pack-all, publish or finalize");
}
