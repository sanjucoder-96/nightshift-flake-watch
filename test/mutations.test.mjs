import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inspectModule } from "../src/mutations.mjs";
import { diagnose } from "../src/diagnosis.mjs";
import { probe } from "../src/probe.mjs";
import { runCycle } from "../src/workflow.mjs";
import { root, standIns } from "../test-support/stand-ins.mjs";

function site(line, binding = "const list = [2, 1];", parameter = "") {
  return inspectModule(binding + "\nexport function read(" + parameter + ") {\n  " + line + "\n}\n", "list.mjs")[0];
}

test("only direct calls on module arrays qualify for copy-on-write", () => {
  for (const [from, to] of [["sort()", "toSorted()"], ["sort(cmp)", "toSorted(cmp)"], ["reverse()", "toReversed()"]]) {
    const result = site("return list." + from + ";");
    assert.equal(result.expected, "return list." + to + ";");
    assert.equal(result.receiver, "list");
  }
  for (const expr of ["sort(getOrder())", "sort(...args)", "sort(a,b)", "reverse(foo)", "sort().reverse()", "splice(1)", "sort?.()"]) {
    assert.equal(site("return list." + expr + ";"), undefined);
  }
  for (const line of ['return list["sort"]();', 'return list?.sort();', 'return list.reverse(); // keep', 'return "list.sort()";']) {
    assert.equal(site(line), undefined);
  }
  assert.equal(site("return list.sort();", "const list = makeList();"), undefined);
  assert.equal(site("return list.sort();", "const list = [1,,2];"), undefined);
  assert.equal(site("return list.reverse();", undefined, "list"), undefined);
  assert.equal(site("return list.reverse();", "const list = {};"), undefined);
});

test("release sorting: Tirion's copy-on-write fix passes all 12 orders and the patch applies at the project root", async context => {
  const fixture = "examples/semver";
  const original = readFileSync(join(fixture, "releases.mjs"));
  const scan = probe(fixture);
  const diagnosis = diagnose(fixture, scan);
  assert.equal(diagnosis.action, "propose");
  assert.equal(diagnosis.site.receiver, "releases");
  assert.equal(diagnosis.site.line, 7);
  assert.equal(scan.pairsChecked, 12);
  assert.equal(scan.witnesses.length, 2);
  assert.equal(diagnose(fixture, { ...scan, intermittent: [["count"]] }).action, "needs-review");
  const edit = { path: "releases.mjs", search: "releases.sort(compare)", replace: "releases.toSorted(compare)" };
  const doubles = await standIns(context, { attempts: [{ edits: [edit] }] });
  const options = doubles.cycleOptions(fixture, "semver");
  await runCycle(options);
  const after = doubles.read(1, "verification.json");
  assert.equal(after.status, "verified");
  assert.equal(after.pairsChecked, 12);
  assert.deepEqual(after.witnesses, []);
  assert.deepEqual(readFileSync(join(fixture, "releases.mjs")), original);
  execFileSync("/usr/bin/git", ["apply", "--check", join(options.directory, "candidate.patch")], { cwd: root });
});

test("native suites get the library call as a hint, and Tirion's cleanup fixes the order", async context => {
  for (const [name, kind, first] of [["dayjs", "dayjs.locale", "french"], ["slugify", "slugify.extend", "custom"]]) {
    const directory = "examples/" + name;
    const scan = probe(directory);
    assert.equal(scan.witnesses.length, 1);
    const diagnosis = diagnose(directory, scan);
    assert.equal(diagnosis.action, "propose");
    assert.equal(diagnosis.site.kind, kind);
    assert.equal(diagnosis.site.filename, first + ".test.mjs");
    assert.equal(diagnosis.site.line > 0, true);
    assert.equal(diagnose(directory, { ...scan, witnesses: [] }).action, "no-candidate");
  }
  const cleanup = {
    path: "french.test.mjs", search: 'invoice", () => {\n  dayjs.locale("fr");',
    replace: 'invoice", (t) => {\n  dayjs.locale("fr");\n  t.after(() => dayjs.locale("en"));'
  };
  const doubles = await standIns(context, { attempts: [{ edits: [cleanup] }] });
  const handoff = await runCycle(doubles.cycleOptions("examples/dayjs", "dayjs"));
  assert.equal(doubles.read(1, "fix.json").status, "candidate");
  assert.equal(doubles.read(1, "verification.json").status, "verified");
  assert.match(handoff.note, /passed all 6 orders/);
  assert.match(doubles.tirionPrompt(1), /Restore the shared state inside the test that changes it/);
});
