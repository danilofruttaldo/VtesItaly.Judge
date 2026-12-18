/* The Node version is chosen in one place, .nvmrc (just the major).
 * CI (setup-node), prepara-strumenti.ps1 and local runs read it from there;
 * the files that have to repeat it are checked here, so a version bump
 * forgotten halfway fails the tests instead of reaching production. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** @param {string} path */
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const NODE = read(".nvmrc").trim();

test(".nvmrc holds only the major version", () => {
  assert.match(NODE, /^\d+$/);
});

test("package.json engines asks for the same major", () => {
  const engines = JSON.parse(read("package.json")).engines?.node ?? "";
  assert.match(engines, new RegExp(`^>=\\s*${NODE}(\\.|$)`));
});

for (const file of readdirSync(join(ROOT, ".github/workflows")).filter((f) => /\.ya?ml$/.test(f))) {
  test(`workflow ${file} takes Node only from .nvmrc`, () => {
    const text = read(`.github/workflows/${file}`);
    const setups = text.match(/uses: actions\/setup-node@/g)?.length ?? 0;
    const fromNvmrc = text.match(/node-version-file: \.nvmrc/g)?.length ?? 0;
    assert.equal(fromNvmrc, setups);
    assert.doesNotMatch(text, /^\s*node-version:/m);
    if (/^\s*(- )?run: .*\b(npm|npx|node) /m.test(text) || /\n\s+(npm|npx|node) /.test(text)) {
      assert.ok(setups > 0, "runs npm/node without actions/setup-node");
    }
  });
}
for (const file of [".vscode/settings.json", ".vscode/launch.json", ".vscode/tasks.json"]) {
  test(`${file} uses the Node of .nvmrc from ../.strumenti`, () => {
    const found = [...read(file).matchAll(/\.strumenti\/node-(\d+)/g)].map((m) => m[1]);
    assert.ok(found.length > 0, "no .strumenti/node-<n> path");
    assert.deepEqual(new Set(found), new Set([NODE]));
  });
}

test("the shared vtesItaly.code-workspace, if present, uses the same Node", () => {
  // Outside the repository (C:\src): checked on the dev machine, skipped in CI.
  const workspace = join(ROOT, "..", "vtesItaly.code-workspace");
  if (!existsSync(workspace)) return;
  const found = [...readFileSync(workspace, "utf8").matchAll(/\.strumenti\/node-(\d+)/g)].map((m) => m[1]);
  assert.deepEqual(new Set(found), new Set([NODE]));
});

test("no Dockerfile pins another Node", () => {
  if (!existsSync(join(ROOT, "Dockerfile"))) return;
  for (const m of read("Dockerfile").matchAll(/FROM node:(\d+)/g)) assert.equal(m[1], NODE);
});
