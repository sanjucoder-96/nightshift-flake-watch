import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { reportNote, writeReport } from "../src/report.mjs";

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
