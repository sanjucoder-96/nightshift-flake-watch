import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { probe } from "../src/probe.mjs";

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
