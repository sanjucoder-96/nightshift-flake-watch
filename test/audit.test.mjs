import assert from "node:assert/strict";
import { test } from "node:test";
import { audit } from "../src/audit.mjs";

function sequence() {
  const rows = [];
  let clock = 0;
  const add = (event, detail) => rows.push({ event, timestamp: new Date(clock).toISOString(), ...detail });
  add("shift-started", { intervalMinutes: 15 });
  for (let cycle = 1; cycle <= 25; cycle++) {
    add("cycle-started", { cycle });
    add("scan-finished");
    add("repair-finished");
    add("checkpoint", { phase: "finished" });
    add("cycle-finished", { cycle });
    if (cycle < 25) clock += 900000;
  }
  add("shift-finished", { cycles: 25, elapsedSeconds: 21600 });
  return rows;
}

test("the continuity audit requires six hours of ordered, checkpointed work", () => {
  const rows = sequence();
  assert.equal(audit(rows).cycles, 25);
  for (const event of ["workflow-resumed", "shift-resumed", "shift-error", "shift-started"]) {
    assert.throws(() => audit(rows.toSpliced(2, 0, { ...rows[2], event })), /Interrupted/);
  }
  assert.throws(() => audit(rows.slice(0, -1)), /completed shift/);
  assert.throws(() => audit(rows.toSpliced(4, 1)), /checkpoint/);
  assert.throws(() => audit(rows.toSpliced(6, 5)), /gap/);
  assert.throws(() => audit(rows.toSpliced(2, 1)), /unordered/);
  assert.throws(() => audit(rows.with(-1, { ...rows.at(-1), elapsedSeconds: 1 })), /six hours/);
});
