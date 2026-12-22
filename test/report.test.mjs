import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { reportNote, writeReport } from "../src/report.mjs";
import { runCycle } from "../src/workflow.mjs";
import { startGitHub } from "../test-support/github.mjs";
import { setEnv, standIns, suiteFiles } from "../test-support/stand-ins.mjs";

test("interactive report preserves run data without interpreting agent text as HTML", (context) => {
  const directory = mkdtempSync(join(process.cwd(), ".test-report-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const cycle = join(directory, "cycle-1");
  mkdirSync(cycle);
  const note = "</script><script>untrusted()</script>";
  writeFileSync(join(cycle, "handoff.json"), JSON.stringify({ note }));
  writeFileSync(join(cycle, "verification.json"), JSON.stringify({ status: "no-candidate" }));
  writeFileSync(join(cycle, "scan.json"), JSON.stringify({ pairsChecked: 2, witnesses: [], intermittent: [] }));
  writeFileSync(join(directory, "events.jsonl"), '{"event":"complete"}\n');
  writeReport(directory, "report-test", { startedAt: 10, completed: 1, finishedAt: 50 });
  const html = readFileSync(join(directory, "report.html"), "utf8");
  assert.equal(html.includes(note), false);
  const encoded = html.split('type="application/json">')[1].split("</script>")[0];
  assert.equal(JSON.parse(encoded).cycles[0].note, note);
});

test("verified reports use measured facts even when a draft contradicts the patch", () => {
  const verified = { status: "verified" };
  const note = reportNote(verified, "Shared target. No edit was made. Merged.");
  assert.match(note, /tested on a disposable copy/);
  assert.match(note, /mutating the original/);
  assert.doesNotMatch(note, /No edit|Merged/);
  assert.match(reportNote(verified, "OK"), /regression tests/);
});

test("the morning report leads with what happened overnight and links each pull request", async context => {
  const github = await startGitHub({ repository: "night/flake", project: "night_flake", files: suiteFiles("fixture"), verdicts: ["success"] });
  context.after(() => github.close());
  const doubles = await standIns(context, { answers: "</p><script>draft()</script>" });
  setEnv(context, {
    FLAKE_WATCH_GITHUB_REPO: "night/flake", FLAKE_WATCH_GITHUB_TOKEN: "test-token", FLAKE_WATCH_GITHUB_API: github.url,
    FLAKE_WATCH_SONAR_API: github.url, SONAR_PROJECT_KEY: "night_flake", FLAKE_WATCH_GATE_POLL_SECONDS: "0"
  });
  for (let cycle = 1; cycle <= 2; cycle++) {
    const options = doubles.cycleOptions("fixture");
    writeFileSync(join(options.directory, "handoff.json"), JSON.stringify(await runCycle(options)));
  }
  writeReport(doubles.run, "overnight", { startedAt: 10, finishedAt: 50, completed: 2, fixtures: ["fixture"] });
  const markdown = readFileSync(join(doubles.run, "morning-report.md"), "utf8");
  assert.match(markdown, /## Overnight/);
  assert.match(markdown, /- 2 scans checked 12 test orders and confirmed 4 failing orders\./);
  assert.match(markdown, /- Tirion ran 1 time\. 1 fix passed every order on a copy\./);
  assert.match(markdown, /- 1 pull request opened, 1 merged into staging after SonarQube passed, 0 held\./);
  assert.match(markdown, /## Needs you\n\n- \*\*fixture\*\* · `bulkMode` failed after `fastMode` · SonarQube passed pull request #1\./);
  assert.match(markdown, /\[PR #1\]\(http:\/\/127\.0\.0\.1:\d+\/pull\/1\)/);
  assert.match(markdown, /\| attempt 1 · candidate \(scan 1\) \| #1 · merged \|/);
  const html = readFileSync(join(doubles.run, "report.html"), "utf8");
  assert.equal(html.includes("<script>draft()"), false);
  const data = JSON.parse(html.split('type="application/json">')[1].split("</script>")[0]);
  assert.equal(data.counts.pullRequests, 1);
  assert.equal(data.cycles[0].gate.status, "merged");
  assert.equal(data.cycles[0].agentNote, "</p><script>draft()</script>");
});
