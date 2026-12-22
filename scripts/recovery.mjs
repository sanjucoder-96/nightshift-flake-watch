// Pull-the-plug drill. Start a one-scan shift, SIGKILL it while Tirion is writing the fix (or, with
// --at gate, while the pull request waits for SonarQube), restart it, and check what the restart did.
// --fixture picks the suite. For --at gate it must live inside FLAKE_WATCH_REPO_ROOT.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
  allowPositionals: true, options: {
    at: { type: "string", default: "fix" }, "wait-seconds": { type: "string", default: "3" }, fixture: { type: "string" }
  }
});
const waitMs = Number(values["wait-seconds"]) * 1000;
if (!Number.isFinite(waitMs) || waitMs < 0) throw new Error("--wait-seconds must be a number");
const id = positionals[0] ?? "recovery-" + Date.now();
if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(id)) throw new Error("Invalid recovery ID");
const stops = { fix: "fix-running", gate: "gate-in-flight" };
const stopEvent = stops[values.at];
if (!stopEvent) throw new Error("Use --at fix or --at gate");
// Pass drill input as structured data. No user-provided input enters the command line.
function startDrill(capture) {
  const child = spawn(process.execPath, ["src/shift.mjs", "--recovery-stdin"], {
    stdio: ["pipe", capture ? "pipe" : "ignore", "inherit"]
  });
  child.stdin.end(JSON.stringify({ id, fixture: values.fixture && resolve(values.fixture) }));
  return child;
}
const directory = join("runs", id);
const readEvents = () => readFileSync(join(directory, "events.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
const readCycle = name => JSON.parse(readFileSync(join(directory, "cycle-1", name), "utf8"));

const original = startDrill(true);
const stopped = once(original, "exit");
const timeout = setTimeout(() => original.kill("SIGKILL"), 900_000);
let reached = false;
try {
  for await (const line of createInterface({ input: original.stdout })) {
    if (line.startsWith("{") && JSON.parse(line).event === stopEvent) {
      reached = true;
      // Give Tirion a moment to start working, so the plug is pulled mid-run.
      if (values.at === "fix") await delay(waitMs);
      console.log("Stopping PID " + original.pid + " with SIGKILL at " + stopEvent);
      original.kill("SIGKILL");
      break;
    }
  }
  const [, signal] = await stopped;
  assert.ok(reached, "The shift never reached " + stopEvent);
  assert.equal(signal, "SIGKILL");
} finally {
  clearTimeout(timeout);
}

const checkpoint = readCycle("checkpoint.json");
assert.ok(checkpoint.completedNodeIds.includes("scan"));
assert.ok(checkpoint.nextNodeIds.includes(values.at), "Omega's checkpoint should point at " + values.at);
console.log("Saved steps: " + checkpoint.completedNodeIds.join(", "));
console.log("Restarting from: " + checkpoint.nextNodeIds.join(", "));
const before = readEvents().length;

const restarted = startDrill(false);
console.log("Restarted process " + restarted.pid);
const [code] = await once(restarted, "exit");
assert.equal(code, 0, "The restarted workflow failed");

const events = readEvents();
const after = events.slice(before);
const count = (rows, name) => rows.filter(({ event }) => event === name).length;
assert.equal(count(events, "scan-finished"), 1, "The saved scan ran again");
assert.equal(count(events, "shift-finished"), 1);
assert.deepEqual(after.find(row => row.event === "workflow-resumed")?.next, [values.at]);
const attempts = readCycle("tirion-attempts.json");
if (values.at === "fix") {
  assert.equal(attempts[0].status, "abandoned", "The cut-off Tirion attempt should be marked abandoned");
  assert.ok(attempts.slice(1).every(item => item.status !== "abandoned"));
  console.log("Tirion attempt 1 was abandoned by the crash. Attempt " + attempts.at(-1).attempt + " finished with " + attempts.at(-1).status + ".");
} else {
  const gate = readCycle("gate.json");
  assert.notEqual(gate.status, "unconfigured", "The gate never ran. Check the local gate report.");
  const repeats = after.filter(row => row.event === "fix-in-flight" && row.trigger !== "sonarqube");
  assert.equal(repeats.length, 0, "The restart asked Tirion again for a fix that was already verified");
  const pulls = new Set(events.filter(row => row.event === "pull-request").map(row => row.number));
  assert.ok(pulls.size <= 1, "The restart opened a second pull request");
  console.log("The verified fix was kept. See the local gate report for the result.");
}
console.log("PASS: restart finished the shift without repeating the saved scan");
