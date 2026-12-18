import { execFileSync } from "node:child_process";
import { withFileLock } from "@future-agi/omega-core";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { logEvent, readJson, writeAtomic } from "./artifacts.mjs";
import { writeReport } from "./report.mjs";
import { runCycle } from "./workflow.mjs";

const { values } = parseArgs({
  options: {
    id: { type: "string" },
    fixture: { type: "string" },
    minutes: { type: "string", default: "360" },
    "interval-minutes": { type: "string", default: "15" },
  }
});
const minutes = Number(values.minutes);
const interval = Number(values["interval-minutes"]);
if (minutes > 10080 || interval > 10080 || !values.minutes.trim() || !Number.isFinite(minutes) || minutes < 0 ||
    !Number.isFinite(interval) || interval <= 0) {
  throw new Error("Supply a nonnegative --minutes and a positive --interval-minutes");
}

const root = fileURLToPath(new URL("..", import.meta.url));
const fixture = resolve(values.fixture ?? join(root, "fixture"));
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
    fixture,
    deadline: startedAt + minutes * 60_000,
    interval: interval * 60_000,
    completed: 0,
    nextAt: startedAt
  };
  if (prior && values.fixture && fixture !== state.fixture) throw new Error("Run ID belongs to another fixture");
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
        logEvent(logFile, "cycle-started", { cycle });
        const note = await runCycle({
          fixture: state.fixture, revision: state.revision, directory: cycleDirectory, logFile, offset: cycle - 1,
        });
        writeAtomic(outputFile, JSON.stringify({ note }));
        logEvent(logFile, "cycle-finished", { cycle });
      }
      state.completed = cycle;
      const now = Date.now();
      if (now >= state.deadline) state.finishedAt = now;
      state.nextAt = Math.min(state.deadline, now + state.interval);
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
