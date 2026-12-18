import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const id = process.argv[2] ?? "recovery-" + Date.now();
if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(id)) throw new Error("Invalid recovery ID");
const args = ["src/shift.mjs", "--id", id, "--minutes", "0"];
const log = join("runs", id, "events.jsonl");

const original = spawn(process.execPath, args, {
  stdio: ["ignore", "pipe", "inherit"]
});
const stopped = once(original, "exit");
const timeout = setTimeout(() => original.kill("SIGKILL"), 360_000);
let sawRepair = false;
try {
  for await (const line of createInterface({ input: original.stdout })) {
    console.log(line);
    if (line.trim().startsWith("{") && JSON.parse(line).event === "repair-in-flight") {
      sawRepair = true;
      console.log("Stopping PID " + original.pid + " with SIGKILL during repair");
      original.kill("SIGKILL");
      break;
    }
  }
  const [, signal] = await stopped;
  assert.ok(sawRepair, "The repair node never became active");
  assert.equal(signal, "SIGKILL");
} finally {
  clearTimeout(timeout);
}

const checkpoint = JSON.parse(readFileSync(join("runs", id, "cycle-1", "checkpoint.json"), "utf8"));
assert.ok(checkpoint.completedNodeIds.includes("scan"));
assert.ok(checkpoint.nextNodeIds.includes("repair"));
console.log("Saved steps: " + checkpoint.completedNodeIds.join(", "));
console.log("Restarting from: " + checkpoint.nextNodeIds.join(", "));

const restarted = spawn(process.execPath, args, { stdio: "inherit" });
console.log("Restarted process " + restarted.pid);
const [code] = await once(restarted, "exit");
assert.equal(code, 0, "The restarted workflow failed");
const events = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
assert.equal(events.filter(({ event }) => event === "scan-finished").length, 1);
assert.equal(events.filter(({ event }) => event === "shift-finished").length, 1);
console.log("PASS: restart completed the shift without repeating the saved scan");
