import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { morningCounts } from "../src/morning-counts.mjs";
import { renderReport } from "../src/report.mjs";

function payload(html) {
  return JSON.parse(html.split('id="payload" type="application/json">')[1].split("</script>")[0]);
}

const recorded = payload(readFileSync("runs/rotating-retry/report.html", "utf8"));

test("the briefing keeps all 84 cycles separate from unique failures and patches", () => {
  const expected = { orders: 630, uniqueFailures: 8, uniquePatches: 2, retests: 372, holds: 43 };
  assert.deepEqual(morningCounts(recorded.cycles), { ...expected, tirionRuns: 0, pullRequests: 0, merged: 0 });
  const { counts, recording, ...data } = payload(readFileSync("docs/morning-report.html", "utf8"));
  assert.deepEqual(data, recorded);
  assert.deepEqual(counts, expected);
  assert.ok(recording.mp3.length > 1000);
  assert.match(recording.text, /Eight test orders/);
});

test("a gate hold or a failed verification never adds a patch to the ready count", () => {
  const cycle = recorded.cycles[0];
  const changed = (status, gate) => ({
    ...cycle, verification: { ...cycle.verification, status, gate }
  });
  for (const gate of [undefined, { status: "ERROR" }, { status: "pending" }]) {
    assert.equal(morningCounts([changed("verified", gate)]).uniquePatches, 0);
  }
  const gated = (status, gate) => ({ ...cycle, verification: { ...cycle.verification, status }, gate });
  for (const status of ["held", "pending", "unconfigured", "closed", "error"]) {
    assert.equal(morningCounts([gated("verified", { status })]).uniquePatches, 0);
  }
  assert.equal(morningCounts([gated("verified", { status: "merged", pr: { number: 3 } })]).uniquePatches, 1);
  assert.equal(morningCounts([gated("verified", { status: "merged", pr: { number: 3 } })]).merged, 1);
  const failed = morningCounts([changed("failed", { status: "OK" })]);
  assert.equal(failed.uniquePatches, 0);
  assert.equal(failed.retests, 0);
  const other = { ...cycle, scan: { ...cycle.scan, suite: "second" } };
  assert.equal(morningCounts([cycle, other]).uniqueFailures, 4);
  assert.equal(morningCounts([cycle, other]).uniquePatches, 1);
});

test("new reports omit the previous run's audio and safely embed optional transcripts", () => {
  const sample = { ...recorded, cycles: recorded.cycles.slice(0, 1), events: [] };
  const text = "</script><script>unsafe()</script>";
  const html = renderReport(sample, { mp3: "", text });
  assert.equal(html.includes(text), false);
  assert.equal(payload(html).recording.text, text);
  assert.equal(payload(renderReport(sample)).recording, undefined);
});
