import { execFileSync } from "node:child_process";
import { withFileLock } from "@future-agi/omega-core";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { logEvent, readJson, writeAtomic } from "./artifacts.mjs";
import { writeReport } from "./report.mjs";
import { advanceShift, scheduledSuite, selectSuites } from "./rotation.mjs";
import { runCycle } from "./workflow.mjs";

const { values } = parseArgs({
  options: {
    "recovery-stdin": { type: "boolean" },
    id: { type: "string" },
    fixture: { type: "string", multiple: true },
    minutes: { type: "string", default: "360" },
    "interval-minutes": { type: "string", default: "15" },
  }
});
if (values["recovery-stdin"]) {
  const { id, fixture } = JSON.parse(readFileSync(0, "utf8"));
  if (typeof id !== "string" || (fixture !== undefined && typeof fixture !== "string")) {
    throw new TypeError("Invalid recovery input");
  }
  values.id = id;
  values.fixture = fixture ? [fixture] : undefined;
  values.minutes = "0";
}
const minutes = Number(values.minutes);
const interval = Number(values["interval-minutes"]);
if (minutes > 10080 || interval > 10080 || !values.minutes.trim() || !Number.isFinite(minutes) || minutes < 0 ||
    !Number.isFinite(interval) || interval <= 0) {
  throw new Error("Supply a nonnegative --minutes and a positive --interval-minutes");
}

const root = fileURLToPath(new URL("..", import.meta.url));
const id = values.id ?? new Date().toISOString().replace(/[:.]/g, "-");
if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(id)) throw new Error("Invalid run ID");
const directory = join(root, "runs", id);
const stateFile = join(directory, "shift.json");
const logFile = join(directory, "events.jsonl");
const reportFile = join(directory, "report.html");

function sourceRevision() {
  try {
    const git = (...args) => execFileSync("/usr/bin/git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (git("status", "--porcelain", "--", "src", "fixture", "examples", "package*.json")) return "modified";
    return git("rev-parse", "HEAD");
  } catch {
    return "unknown";
  }
}

mkdirSync(directory, { recursive: true });
await withFileLock(join(directory, "shift.lock"), async () => {
  const startedAt = Date.now();
  const prior = readJson(stateFile);
  if (!prior && existsSync(logFile)) throw new Error("Archived evidence exists. Choose a fresh run ID.");
  const state = prior ?? {
    startedAt,
    revision: sourceRevision(),
    fixtures: [],
    deadline: startedAt + minutes * 60_000,
    interval: interval * 60_000,
    completed: 0,
    nextAt: startedAt
  };
  state.fixtures = selectSuites(values.fixture, prior, join(root, "fixture"));
  if (!prior) writeAtomic(stateFile, JSON.stringify(state));
  if (!state.finishedAt) {
    logEvent(logFile, prior ? "shift-resumed" : "shift-started", {
      id, revision: state.revision, model: process.env.NIGHTSHIFT_MODEL || "qwen3-4b", deadline: new Date(state.deadline).toISOString(), intervalMinutes: state.interval / 60_000
    });
    try {
      await workUntilDeadline();
    } catch (error) {
      logEvent(logFile, "shift-error", { message: error.message });
      process.exitCode = 1;
    }
  } else {
    writeReport(directory, id, state);
    console.log(reportFile);
  }

  async function workUntilDeadline() {
    do {
      await delay(Math.max(0, state.nextAt - Date.now()));
      if (state.revision && sourceRevision() !== state.revision) throw new Error("Source revision changed during shift");
      const cycle = state.completed + 1;
      const cycleDirectory = join(directory, "cycle-" + cycle);
      mkdirSync(cycleDirectory, { recursive: true });
      const outputFile = join(cycleDirectory, "handoff.json");
      const savedOutput = readJson(outputFile);
      if (!savedOutput) {
        const task = scheduledSuite(state.fixtures, state.completed);
        logEvent(logFile, "cycle-started", { cycle, suite: task.suite });
        const handoff = await runCycle({
          ...task, revision: state.revision, directory: cycleDirectory, logFile, runDirectory: directory, runId: id, cycle
        });
        writeAtomic(outputFile, JSON.stringify(handoff));
        logEvent(logFile, "cycle-finished", { cycle });
      }
      advanceShift(state, Date.now());
      writeAtomic(stateFile, JSON.stringify(state));
      if (!state.finishedAt) writeReport(directory, id, state);
    } while (!state.finishedAt);
    logEvent(logFile, "shift-finished", {
      cycles: state.completed, elapsedSeconds: Math.floor((state.finishedAt - state.startedAt) / 1_000)
    });
    writeReport(directory, id, state);
    console.log(reportFile);
  }
}, { timeoutMs: 1000, staleMs: Number.POSITIVE_INFINITY });
