import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inspectModule } from "../src/mutations.mjs";
import { diagnose } from "../src/diagnosis.mjs";
import { probe } from "../src/probe.mjs";
import { proposeRepair, verifyRepair } from "../src/repair.mjs";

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

test("release sorting preserves its comparator and the exported patch applies at the project root", async context => {
  const directory = mkdtempSync(join(process.cwd(), ".test-semver-"));
  const old = process.env.TIRION_BIN;
  context.after(() => {
    if (old) process.env.TIRION_BIN = old;
    else delete process.env.TIRION_BIN;
    rmSync(directory, { recursive: true, force: true });
  });
  process.env.TIRION_BIN = join(directory, "review");
  const respond = line => writeFileSync(process.env.TIRION_BIN, "#!/bin/sh\necho '" + line + "'\n", { mode: 0o700 });
  const fixture = "examples/semver";
  const original = readFileSync(join(fixture, "releases.mjs"));
  const scan = probe(fixture);
  const diagnosis = diagnose(fixture, scan);
  assert.equal(diagnosis.site.receiver, "releases");
  assert.equal(diagnosis.site.line, 7);
  assert.equal(scan.pairsChecked, 12);
  assert.equal(scan.witnesses.length, 2);
  assert.equal(diagnose(fixture, { ...scan, intermittent: [["count"]] }).action, "needs-review");
  const args = [fixture, directory, scan.witnesses[0], "Review the ordering"];
  const stale = await proposeRepair(...args, { ...diagnosis.site, line: 10 });
  assert.equal(stale.status, "needs-review");
  respond("return releases.toSorted();");
  assert.equal((await proposeRepair(...args)).status, "needs-review");
  assert.equal(existsSync(join(directory, "candidate.patch")), false);
  rmSync(join(directory, "proposal.json"));
  respond("return releases.toSorted(compare);");
  const proposal = await proposeRepair(...args, diagnosis.site);
  const after = verifyRepair(directory, proposal);
  assert.equal(after.status, "verified");
  assert.equal(after.pairsChecked, 12);
  assert.deepEqual(after.witnesses, []);
  assert.deepEqual(readFileSync(join(fixture, "releases.mjs")), original);
  execFileSync("git", ["apply", "--check", join(directory, proposal.patch)]);
});

test("native library calls produce source hints without a repair", () => {
  for (const [name, kind, first] of [["dayjs", "dayjs.locale", "french"], ["slugify", "slugify.extend", "custom"]]) {
    const directory = "examples/" + name;
    const scan = probe(directory);
    assert.equal(scan.witnesses.length, 1);
    const diagnosis = diagnose(directory, scan);
    assert.equal(diagnosis.action, "needs-review");
    assert.equal(diagnosis.site.kind, kind);
    assert.equal(diagnosis.site.filename, first + ".test.mjs");
    assert.equal(diagnosis.site.line > 0, true);
    assert.equal(diagnose(directory, { ...scan, witnesses: [] }).action, "no-candidate");
  }
});
