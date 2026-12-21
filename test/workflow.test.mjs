import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { handoffNote, runCycle } from "../src/workflow.mjs";
import { assignFix, root, standIns } from "../test-support/stand-ins.mjs";

const comment = { path: "retry-policy.mjs", search: "export function", replace: "// Tirion looked here.\nexport function" };

test("Tirion's fix is verified on every order and a rerun repeats nothing", async context => {
  const doubles = await standIns(context, { env: { GITHUB_TOKEN: "never-for-tirion", GH_TOKEN: "never", FLAKE_WATCH_GITHUB_TOKEN: "never" } });
  const options = doubles.cycleOptions("fixture");
  const before = readFileSync(join(root, "fixture", "retry-policy.mjs"), "utf8");
  const handoff = await runCycle(options);
  assert.match(handoff.note, /^Tirion's fix passed all 6 orders on a copy\. Pull requests are off/);
  assert.equal(handoff.agentNote, "Handoff draft.");
  const verification = doubles.read(1, "verification.json");
  assert.equal(verification.status, "verified");
  assert.equal(verification.pairsChecked, 6);
  assert.deepEqual(verification.witnesses, []);
  assert.equal(verification.handoff.verified, true);
  const fix = doubles.read(1, "fix.json");
  assert.deepEqual([fix.status, fix.attempt, fix.trigger, fix.files], ["candidate", 1, "triage", ["retry-policy.mjs"]]);
  assert.equal(fix.tirion.session, "sess_fake0001");
  const patch = readFileSync(join(options.directory, "candidate.patch"), "utf8");
  assert.match(patch, /^\+\+\+ b\/fixture\/retry-policy\.mjs$/m);
  execFileSync("/usr/bin/git", ["apply", "--check", join(options.directory, "candidate.patch")], { cwd: root });
  assert.equal(readFileSync(join(root, "fixture", "retry-policy.mjs"), "utf8"), before);

  const call = doubles.tirionCall(1);
  for (const flag of ["--mode", "--access", "--prompt-permission-mode", "--no-subagents", "--result-file"]) assert.ok(call.args.includes(flag));
  assert.equal(call.args[call.args.indexOf("--cd") + 1], join(options.directory, "candidate-a1"));
  assert.ok(!call.env.some(name => /GITHUB|GH_TOKEN/.test(name)), "GitHub credentials reached Tirion");
  const prompt = doubles.tirionPrompt(1);
  assert.match(prompt, /bulkMode fails right after fastMode/);
  assert.match(prompt, /Triage agent's reading: Triage: shared state leaks/);
  assert.match(prompt, /Do not edit those two files/);
  assert.match(prompt, /Keep every test name, assertion and expected value/);

  const requests = doubles.model.requests.length;
  assert.deepEqual(await runCycle(options), handoff);
  assert.equal(doubles.model.requests.length, requests);
  assert.equal(doubles.tirionRuns(), 1);
});

test("a fix that still fails goes back to Tirion once with the verifier's refutation", async context => {
  const doubles = await standIns(context, { attempts: [{ edits: [comment] }, { edits: [assignFix] }] });
  await runCycle(doubles.cycleOptions("fixture"));
  const attempts = doubles.read(1, "tirion-attempts.json");
  assert.deepEqual(attempts.map(item => [item.attempt, item.trigger, item.status]), [[1, "triage", "succeeded"], [2, "verifier", "succeeded"]]);
  const prompt = doubles.tirionPrompt(2);
  assert.match(prompt, /INDEPENDENT VERIFIER REFUTATION/);
  assert.match(prompt, /Order-matrix verifier/);
  assert.match(prompt, /4 ordered pairs still fail on your copy/);
  assert.match(readFileSync(join(doubles.run, "cycle-1", "candidate-a2", "retry-policy.mjs"), "utf8"), /Tirion looked here[\s\S]*\{\}, defaultPolicy/);
  assert.equal(doubles.read(1, "verification.json").status, "verified");
  assert.ok(doubles.events().some(row => row.event === "handoff" && row.from === "Order-matrix verifier"));
});

test("guardrails reject a harness edit before any test runs, and the reason goes back to Tirion", async context => {
  const harness = { path: "cases.mjs", search: "{ maxAttempts: 7, delayMs: 25 }", replace: "{ maxAttempts: 7, delayMs: 0 }" };
  const doubles = await standIns(context, { attempts: [{ edits: [harness] }, { edits: [harness] }] });
  const handoff = await runCycle(doubles.cycleOptions("fixture"));
  const fix = doubles.read(1, "fix.json");
  assert.equal(fix.status, "rejected");
  assert.match(fix.reason, /edited the test harness cases\.mjs/);
  assert.match(doubles.tirionPrompt(2), /Flake Watch guardrails/);
  assert.equal(doubles.read(1, "verification.json").status, "rejected");
  assert.match(handoff.note, /No patch was proposed/);
  assert.equal(doubles.read(1, "gate.json").status, "skipped");
});

test("a failed Tirion run leaves the suite untouched and is not retried when retries are off", async context => {
  const doubles = await standIns(context, {
    attempts: [{ exitCode: 1, error: "provider unavailable" }], env: { FLAKE_WATCH_TIRION_RETRIES: "0" }
  });
  const handoff = await runCycle(doubles.cycleOptions("fixture"));
  const fix = doubles.read(1, "fix.json");
  assert.equal(fix.status, "needs-review");
  assert.match(fix.reason, /Tirion did not finish \(failed\)\. provider unavailable/);
  assert.equal(doubles.tirionRuns(), 1);
  assert.match(handoff.note, /bulkMode failed twice after fastMode\..*No patch was proposed\./);
});

test("a repeated failure reuses the earlier fix instead of asking Tirion again", async context => {
  const doubles = await standIns(context);
  await runCycle(doubles.cycleOptions("fixture"));
  const second = await runCycle(doubles.cycleOptions("fixture"));
  assert.equal(doubles.tirionRuns(), 1);
  const fix = doubles.read(2, "fix.json");
  assert.equal(fix.reusedFrom, 1);
  assert.equal(fix.workspace, "../cycle-1/candidate-a1");
  assert.equal(doubles.read(2, "verification.json").reusedFrom, 1);
  assert.match(second.note, /passed all 6 orders/);
  const ledger = JSON.parse(readFileSync(join(doubles.run, "fixes.json"), "utf8"));
  assert.deepEqual(Object.values(ledger).map(entry => [entry.cycle, entry.tries, entry.verification]), [[1, 1, "verified"]]);
});

test("the morning note states only what the evidence shows", context => {
  const directory = mkdtempSync(join(root, ".test-note-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const write = (name, value) => writeFileSync(join(directory, name), JSON.stringify(value));
  write("scan.json", { witnesses: [{ predecessor: "A", victim: "B" }] });
  write("verification.json", { status: "needs-review", reason: "Tirion did not finish (timed_out)." });
  const draft = "Merged the fix into main.";
  const held = handoffNote(directory, draft);
  assert.equal(held.note, "B failed twice after A. Tirion did not finish (timed_out). No patch was proposed.");
  assert.equal(held.agentNote, draft);
  write("verification.json", { status: "failed", witnesses: [{}, {}] });
  assert.match(handoffNote(directory, draft).note, /still failed 2 orders, so it was not proposed/);
  write("verification.json", { status: "verified", pairsChecked: 6 });
  write("gate.json", { status: "held", staging: "night-shift/staging", reason: "SonarQube's quality gate did not pass." });
  assert.match(handoffNote(directory, draft).note, /stays out of night-shift\/staging\. SonarQube's quality gate did not pass\./);
  write("gate.json", { status: "merged", staging: "night-shift/staging", pr: { number: 7 } });
  assert.match(handoffNote(directory, draft).note, /SonarQube's gate on pull request #7\. It is on night-shift\/staging/);
  write("scan.json", { witnesses: [] });
  write("verification.json", { status: "no-candidate" });
  assert.equal(handoffNote(directory, draft).note, "No order dependency was confirmed. Nothing was sent to Tirion.");
});
