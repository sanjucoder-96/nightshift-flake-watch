import assert from "node:assert/strict";

function checkCycle(events, number) {
  const required = ["cycle-started", "scan-finished", "repair-finished", "cycle-finished"];
  assert.deepEqual(events.filter(row => required.includes(row.event)).map(row => row.event), required,
    "Missing, duplicate or unordered work in scan " + number);
  assert.equal(events[0].cycle, number);
  assert.equal(events.at(-1).cycle, number);
  assert.ok(events.some(row => row.event === "checkpoint" && row.phase === "finished"),
    "Missing completed Omega checkpoint in scan " + number);
}

// Check continuity and ordering. A local log cannot authenticate its own timestamps.
export function audit(events) {
  const start = events[0];
  const end = events.at(-1);
  assert.equal(start.event, "shift-started");
  assert.equal(end.event, "shift-finished", "No completed shift");
  const elapsed = Date.parse(end.timestamp) - Date.parse(start.timestamp);
  assert.ok(elapsed >= 21600000 && end.elapsedSeconds >= 21600, "Under six hours");
  assert.ok(start.intervalMinutes > 0 && start.intervalMinutes <= 15, "Use a cadence of 15 minutes or less");
  let previous = Date.parse(start.timestamp);
  let cycle = [];
  let count = 0;
  for (const row of events.slice(1, -1)) {
    const time = Date.parse(row.timestamp);
    assert.ok(time >= previous && time - previous <= (start.intervalMinutes + 1) * 60000,
      "Clock reversal or unexpected gap at " + row.timestamp);
    previous = time;
    assert.ok(!/^(shift-|workflow-resumed)/.test(row.event), "Interrupted shift");
    if (!cycle.length) assert.equal(row.event, "cycle-started");
    cycle.push(row);
    if (row.event === "cycle-finished") {
      checkCycle(cycle, ++count);
      cycle = [];
    }
  }
  assert.equal(cycle.length, 0);
  assert.ok(count >= 2 && count === end.cycles, "Inconsistent cycle totals");
  assert.ok(Math.abs(Date.parse(end.timestamp) - previous) < 60000, "Missing final scan");
  return { cycles: count, elapsedSeconds: Math.floor(elapsed / 1000) };
}
