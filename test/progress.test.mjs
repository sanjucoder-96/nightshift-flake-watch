import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { progress, suiteTotals } from "../src/progress.mjs";

const rows = readFileSync("runs/cross-suite/events.jsonl", "utf8").trim().split("\n").map(line => JSON.parse(line));

test("scheduled waits, late scans, stale handoffs and errors are distinct", () => {
  const complete = rows.slice(0, -1);
  const nextAt = Date.parse(complete.at(-1).timestamp) + 900_000;
  const state = { completed: 4, nextAt };
  const waiting = progress(complete, state, nextAt - 10);
  assert.equal(waiting.phase, "Scheduled wait");
  assert.equal(waiting.nextScan, new Date(nextAt).toISOString());
  assert.equal(progress(complete, state, nextAt + 61_000).phase, "Next scan overdue");
  assert.equal(progress(complete, { completed: 3, nextAt }, nextAt).nextScan, undefined);
  const handoff = rows.slice(0, rows.findLastIndex(row => row.next?.includes("handoff")) + 1);
  assert.equal(progress(handoff, state, Date.parse(handoff.at(-1).timestamp)).phase, "handoff");
  assert.equal(progress(handoff, state, nextAt + 120_000).phase, "No recent activity");
  assert.equal(progress([...handoff, { event: "shift-error" }]).phase, "Stopped with error");
  assert.equal(progress(rows).phase, "Finished");
});

test("completed totals exclude an unfinished handoff and group repeated suites", () => {
  const stats = suiteTotals(rows);
  assert.deepEqual(stats.map(s => [s.suite, s.orders, s.confirmed, s.verified, s.review, s.retested]), [
    ["semver", 12, 2, 1, 0, 12], ["fixture", 6, 4, 1, 0, 6],
    ["dayjs", 6, 1, 0, 1, 0], ["slugify", 6, 1, 0, 1, 0]
  ]);
  assert.deepEqual(suiteTotals(rows.slice(0, -2)), stats.slice(0, 3));
  assert.equal(suiteTotals([...rows, ...rows])[0].cycles, 2);
});
