import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { probe, replay } from "../src/probe.mjs";

const fixture = fileURLToPath(new URL("../fixture", import.meta.url));

test("detects confirmed order-dependent failures on cases that pass in isolation", () => {
  const report = probe(fixture);
  assert.equal(report.isolated, 3);
  assert.equal(report.pairsChecked, 6);
  assert.deepEqual(report.persistentFailures, []);
  const witness = report.witnesses.find(({ predecessor, victim }) =>
    predecessor === "fastMode" && victim === "productionDefaults"
  );
  assert.equal(witness.reproductions, 2);
  assert.equal(witness.expected.delayMs, 25);
  assert.equal(witness.observed.delayMs, 0);
});

test("immutable retry policies pass all six orderings", (context) => {
  const sample = mkdtempSync(join(process.cwd(), ".test-fixture-"));
  context.after(() => rmSync(sample, { recursive: true, force: true }));
  cpSync(fixture, sample, { recursive: true });
  writeFileSync(join(sample, "retry-policy.mjs"),
    "export const retryPolicy = (options = {}) => ({ maxAttempts: 3, delayMs: 25, ...options });\n");
  assert.deepEqual(probe(sample).witnesses, []);
});

test("consistent failures are reported separately from order-dependent failures", (context) => {
  const sample = mkdtempSync(join(process.cwd(), ".test-fixture-"));
  context.after(() => rmSync(sample, { recursive: true, force: true }));
  cpSync(fixture, sample, { recursive: true });
  writeFileSync(join(sample, "retry-policy.mjs"),
    "export const retryPolicy = () => ({ maxAttempts: 3, delayMs: 25 });\n");
  const report = probe(sample);
  assert.deepEqual(report.persistentFailures, ["fastMode", "bulkMode"]);
  assert.deepEqual(report.witnesses, []);
});

test("an inconsistent isolation baseline cannot trigger a patch", (context) => {
  const sample = mkdtempSync(join(process.cwd(), ".test-fixture-"));
  context.after(() => rmSync(sample, { recursive: true, force: true }));
  writeFileSync(join(sample, "test-cases.json"), JSON.stringify(["first", "second"]));
  writeFileSync(join(sample, "cases.mjs"), `
    import { existsSync, writeFileSync } from "node:fs";
    for (const name of process.argv.slice(2)) {
      const passed = name === "first" || existsSync("seen");
      if (name === "second") writeFileSync("seen", "yes");
      console.log(JSON.stringify({ name, passed }));
    }
  `);
  const result = probe(sample);
  assert.deepEqual(result.intermittent, [["second"]]);
  assert.deepEqual(result.witnesses, []);
  assert.ok(result.orders.every(({ status }) => status === "blocked"));
});

test("rejects invalid case manifests and incomplete test output", (context) => {
  const sample = mkdtempSync(join(process.cwd(), ".test-fixture-"));
  context.after(() => rmSync(sample, { recursive: true, force: true }));
  writeFileSync(join(sample, "test-cases.json"), JSON.stringify(["same", "same"]));
  assert.throws(() => probe(sample), /distinct test names/);
  writeFileSync(join(sample, "test-cases.json"), JSON.stringify(["a", "b"]));
  writeFileSync(join(sample, "cases.mjs"), 'console.log(JSON.stringify({name:"a", passed:true}));');
  assert.throws(() => probe(sample), /every requested case/);
});

test("ordinary node:test files reveal slugify's process-wide map in only one direction", () => {
  const result = probe("examples/slugify");
  assert.equal(result.runner, "node:test");
  assert.equal(result.pairsChecked, 6);
  assert.deepEqual(result.persistentFailures, []);
  assert.deepEqual(result.witnesses, [{
    predecessor: "custom.test.mjs", victim: "default.test.mjs", test: "use the default symbol map",
    expected: "'unicode-love-is'", observed: "'unicode-love-is-radioactive'", reproductions: 2
  }]);
  assert.equal(result.orders.filter(pair => pair.status === "passed").length, 5);
});

test("empty and skipped files cannot provide a passing baseline", context => {
  const sample = mkdtempSync(join(process.cwd(), ".test-empty-"));
  context.after(() => rmSync(sample, { recursive: true, force: true }));
  assert.throws(() => probe(sample), /Expected 2/);
  for (const name of ["one", "two"]) {
    writeFileSync(join(sample, name + ".test.mjs"), 'import { test } from "node:test"; test.skip("pending", () => {});');
  }
  assert.throws(() => probe(sample), /runnable node:test/);
});

test("replay checks both directions and rejects nonexistent pairs before running", () => {
  const result = replay(fixture, "fastMode", "productionDefaults");
  assert.equal(result.baseline.every(item => item.passed), true);
  assert.equal(result.forward.observed.delayMs, 0);
  assert.equal(result.forward.reproductions, 2);
  assert.equal(result.reverse, "passed");
  assert.throws(() => replay(fixture, "--version", "bulkMode"), /two different/);
  assert.throws(() => replay(fixture, "missing", "bulkMode"), /two different/);
  assert.throws(() => replay(fixture, "fastMode", "fastMode"), /two different/);
});
