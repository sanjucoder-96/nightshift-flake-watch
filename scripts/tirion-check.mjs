// Plumbing check for the real Tirion CLI: one cycle on the retry-policy suite, with Tirion driven by
// a scripted model instead of yours. It proves the flags, the sealed copy, the guardrails and the
// transcript parsing work with the Tirion you installed. It is a check, never evidence for the shift.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startModel } from "../test-support/model.mjs";
import { startScriptedModel } from "../test-support/scripted-model.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const keep = process.argv.includes("--keep");
const agents = await startModel((body, n) => n === 1 ? "Check run: retry policy mutates shared defaults." : "Check run finished.");
const scripted = await startScriptedModel();
Object.assign(process.env, {
  NIGHTSHIFT_MODEL_URL: agents.url, TIRION_BUILD_PROVIDER_PROFILE: "llamacpp", TIRION_BUILD_BASE_MODEL: "qwen3-4b",
  LLAMACPP_BASE_URL: scripted.url, FLAKE_WATCH_GITHUB_REPO: "", FLAKE_WATCH_GITHUB_TOKEN: "", FLAKE_WATCH_TIRION_RETRIES: "0"
});
mkdirSync(join(root, "runs"), { recursive: true });
const run = mkdtempSync(join(root, "runs", ".tirion-check-"));
const directory = join(run, "cycle-1");
mkdirSync(directory);
const { runCycle } = await import("../src/workflow.mjs");
const { readJson } = await import("../src/artifacts.mjs");
try {
  const handoff = await runCycle({
    fixture: join(root, "fixture"), suite: "fixture", directory, logFile: join(run, "events.jsonl"), offset: 0,
    runId: "tirion-check", cycle: 1, runDirectory: run
  });
  const fix = readJson(join(directory, "fix.json"));
  const verification = readJson(join(directory, "verification.json"));
  console.log(JSON.stringify({
    tirionSession: fix.tirion?.session, provider: fix.tirion?.provider, tools: fix.tirion?.toolCalls?.map(call => call.name),
    fix: fix.status, verification: verification.status, note: handoff.note, reason: fix.reason
  }, null, 2));
  if (verification.status !== "verified") {
    process.exitCode = 1;
    console.error("FAIL: see " + join(directory, "tirion-a1.jsonl") + " and tirion-a1.result.json");
  } else {
    console.log("PASS: the installed Tirion CLI edited a sealed copy, and every order passed.");
  }
} finally {
  agents.close();
  scripted.close();
  if (!keep && process.exitCode !== 1) rmSync(run, { recursive: true, force: true });
}
