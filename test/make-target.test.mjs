import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { makeTarget } from "../scripts/make-target.mjs";
import { sourcePrefix } from "../src/fixer.mjs";

test("the night target copies the four suites with their dependencies and keeps the same paths", context => {
  const parent = mkdtempSync(join(tmpdir(), "flake-target-"));
  context.after(() => rmSync(parent, { recursive: true, force: true }));
  const { target, suites } = makeTarget(join(parent, "night"));
  assert.equal(suites.length, 4);
  for (const suite of suites) assert.ok(existsSync(suite));
  assert.equal(readFileSync(join(target, "fixture", "retry-policy.mjs"), "utf8"), readFileSync("fixture/retry-policy.mjs", "utf8"));
  const manifest = JSON.parse(readFileSync(join(target, "package.json"), "utf8"));
  assert.deepEqual(Object.keys(manifest.dependencies).sort(), ["dayjs", "semver", "slugify"]);
  assert.deepEqual(suites.map(suite => sourcePrefix(suite, target)), ["fixture/", "examples/semver/", "examples/dayjs/", "examples/slugify/"]);
  writeFileSync(join(parent, "busy"), "");
  assert.throws(() => makeTarget(parent), /not empty/);
});
