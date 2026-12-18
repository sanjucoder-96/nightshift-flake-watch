import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { proposeRepair, verifyRepair } from "../src/repair.mjs";

function setup(context, answer) {
  const root = mkdtempSync(join(process.cwd(), ".test-repair-"));
  const fixture = join(root, "fixture");
  const directory = join(root, "run");
  cpSync("fixture", fixture, { recursive: true });
  mkdirSync(directory);
  const reviewer = join(root, "reviewer");
  const saved = process.env.TIRION_BIN;
  process.env.TIRION_BIN = reviewer;
  writeFileSync(reviewer, "#!/bin/sh\nprintf '%s\\n' '" + answer + "'\n", { mode: 0o700 });
  context.after(() => {
    if (saved === undefined) delete process.env.TIRION_BIN;
    else process.env.TIRION_BIN = saved;
    rmSync(root, { recursive: true, force: true });
  });
  return { root, fixture, directory, reviewer };
}

test("only the expected fresh target may be added and the diff applies cleanly", async (context) => {
  const { root, fixture, directory, reviewer } = setup(context, "return Object.assign({}, base, params);");
  const file = join(fixture, "retry-policy.mjs");
  const source = readFileSync(file, "utf8").replaceAll("defaultPolicy", "base").replaceAll("overrides", "params");
  writeFileSync(file, source);
  const result = await proposeRepair(fixture, directory, {}, "Shared state");
  assert.equal(result.status, "candidate");
  rmSync(reviewer);
  assert.deepEqual(await proposeRepair(fixture, directory, {}, "Shared state"), result);
  assert.equal(verifyRepair(directory, result).status, "verified");
  assert.equal(readFileSync(file, "utf8"), source);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  execFileSync("git", ["apply", "--check", join(directory, result.patch)], { cwd: root });
});

test("rejects additional model-generated instructions without running them", async (context) => {
  const { directory, fixture } = setup(context, "return Object.assign({}, defaultPolicy, overrides); extra();");
  const result = await proposeRepair(fixture, directory, {}, "Shared state");
  assert.equal(result.status, "needs-review");
  assert.equal(verifyRepair(directory, result).status, "needs-review");
});

test("rejects ambiguous edits and symlinked sources", async (context) => {
  const { directory, fixture } = setup(context, "return Object.assign({}, defaultPolicy, overrides);");
  const second = join(fixture, "second.mjs");
  cpSync(join(fixture, "retry-policy.mjs"), second);
  assert.equal((await proposeRepair(fixture, directory, {}, "")).status, "needs-review");
  rmSync(second);
  symlinkSync("retry-policy.mjs", second);
  assert.equal((await proposeRepair(fixture, directory, {}, "")).status, "needs-review");
});

test("failed verification stays visible when a candidate still leaks state", (context) => {
  const { directory, fixture } = setup(context, "");
  cpSync(fixture, join(directory, "candidate"), { recursive: true });
  const result = verifyRepair(directory, { status: "candidate", patch: "candidate.patch" });
  assert.equal(result.status, "failed");
  assert.equal(result.witnesses.length, 4);
});

test("native Node suites are diagnostic only, even if a module has an assign site", async context => {
  const { root, directory, reviewer } = setup(context, "");
  rmSync(reviewer);
  const native = join(root, "native");
  cpSync("examples/slugify", native, { recursive: true });
  cpSync("fixture/retry-policy.mjs", join(native, "policy.mjs"));
  const result = await proposeRepair(native, directory, {}, "Review the module cache");
  assert.equal(result.status, "needs-review");
  assert.equal(result.requested, false);
  assert.equal(result.patch, undefined);
});
