import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

export function shellStep(file, name) {
  const workflow = readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), "utf8");
  const start = workflow.indexOf(`- name: ${name}\n`);
  assert.notEqual(start, -1, name);
  const run = workflow.slice(start).match(/^        run: \|\n((?:          [^\n]*\n|\n)+)/m);
  assert.ok(run, name);
  return run[1].replace(/^          /gm, "");
}
