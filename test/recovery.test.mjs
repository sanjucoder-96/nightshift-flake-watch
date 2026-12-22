import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { startGitHub } from "../test-support/github.mjs";
import { assignFix, root, setEnv, standIns, suiteFiles } from "../test-support/stand-ins.mjs";

// Runs the real drill script against stand-ins: the shift is SIGKILLed, restarted and audited.
async function drill(context, at, attempts, extra = []) {
  const id = "test-drill-" + at + "-" + process.pid;
  context.after(() => rmSync(join(root, "runs", id), { recursive: true, force: true }));
  const github = await startGitHub({ repository: "night/flake", project: "night_flake", files: suiteFiles("fixture"), verdicts: ["success"] });
  context.after(() => github.close());
  const doubles = await standIns(context, { attempts });
  setEnv(context, {
    FLAKE_WATCH_GITHUB_REPO: "night/flake", FLAKE_WATCH_GITHUB_TOKEN: "test-token", FLAKE_WATCH_GITHUB_API: github.url,
    FLAKE_WATCH_SONAR_API: github.url, SONAR_PROJECT_KEY: "night_flake", FLAKE_WATCH_GATE_POLL_SECONDS: "1"
  });
  const child = spawn(process.execPath, ["scripts/recovery.mjs", id, "--at", at, "--wait-seconds", "1.5", ...extra], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { output += chunk; });
  const [code] = await once(child, "exit");
  assert.equal(code, 0, output.slice(-2000));
  const read = name => JSON.parse(readFileSync(join(root, "runs", id, "cycle-1", name), "utf8"));
  return { output, github, doubles, read };
}

test("pulling the plug while Tirion works: the restart stops it, abandons the attempt and finishes", async context => {
  const { output, read, github } = await drill(context, "fix", [{ edits: [assignFix], sleepMs: 20000 }, { edits: [assignFix] }]);
  assert.match(output, /Stopping PID \d+ with SIGKILL at fix-running/);
  assert.match(output, /Restarting from: fix/);
  assert.match(output, /PASS: restart finished the shift/);
  const attempts = read("tirion-attempts.json");
  assert.deepEqual(attempts.map(item => item.status), ["abandoned", "succeeded"]);
  assert.equal(attempts[0].stoppedProcesses.length, 1);
  assert.equal(read("verification.json").status, "verified");
  assert.equal(read("gate.json").status, "merged");
  assert.equal(github.pulls.length, 1);
});

test("pulling the plug while the pull request waits: the restart keeps the fix and opens no second pull request", async context => {
  const { output, read, doubles, github } = await drill(context, "gate", [{ edits: [assignFix] }], ["--fixture", "fixture"]);
  assert.match(output, /Restarting from: gate/);
  assert.match(output, /The verified fix was kept/);
  assert.equal(doubles.tirionRuns(), 1);
  assert.equal(read("gate.json").status, "merged");
  assert.equal(github.pulls.length, 1);
});
