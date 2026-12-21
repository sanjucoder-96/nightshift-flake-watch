#!/usr/bin/env node
// Stand-in for the Tirion CLI in tests. It reads a scenario file, edits the --cd folder the way
// Tirion's apply_patch tool does, and prints the same JSONL and result shapes. It is never evidence.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const args = process.argv.slice(2);
const option = name => args[args.indexOf(name) + 1];
const scenarioFile = process.env.FAKE_TIRION_SCENARIO;
const scenario = JSON.parse(readFileSync(scenarioFile, "utf8"));
const counter = scenarioFile + ".count";
const run = (existsSync(counter) ? Number(readFileSync(counter, "utf8")) : 0) + 1;
writeFileSync(counter, String(run));
const step = scenario.attempts[Math.min(run, scenario.attempts.length) - 1];
let prompt = "";
for await (const chunk of process.stdin) prompt += chunk;
writeFileSync(scenarioFile + ".prompt-" + run + ".md", prompt);
writeFileSync(scenarioFile + ".args-" + run + ".json", JSON.stringify({ args, env: Object.keys(process.env).sort() }));

const workspace = option("--cd");
const session = "sess_fake" + String(run).padStart(4, "0");
const print = (type, data) => process.stdout.write(JSON.stringify({ type, data }) + "\n");
print("stream_header", { schema_version: 1, session_id: session, provider: "stand-in", model: "scripted", session_mode: "build" });
if (step.sleepMs) await delay(step.sleepMs);
for (const [index, edit] of (step.edits ?? []).entries()) {
  const file = join(workspace, edit.path);
  const source = readFileSync(file, "utf8");
  if (!source.includes(edit.search)) throw new Error("Scenario search text not found in " + edit.path);
  writeFileSync(file, source.replace(edit.search, edit.replace));
  const call = { call_id: "call_" + index, name: "apply_patch", arguments: { operations: [{ kind: "search_replace", ...edit }] } };
  print("tool_call_started", call);
  print("tool_call_completed", { call_id: call.call_id, tool_name: "apply_patch", status: "Success" });
}
for (const [path, content] of Object.entries(step.create ?? {})) writeFileSync(join(workspace, path), content);
const exitCode = step.exitCode ?? 0;
const result = {
  schema_version: 1, session_id: session, outcome: { status: exitCode === 0 ? "completed" : "failed" }, exit_code: exitCode,
  final_text: step.finalText ?? "Edited the shared state.", error: step.error, provider: "stand-in", effective_model: "scripted",
  tools: { calls: (step.edits ?? []).length }, usage: { session: { input_tokens: 1000, output_tokens: 50 } }
};
print("run_outcome", { outcome: result.outcome });
writeFileSync(option("--result-file"), JSON.stringify(result));
process.exitCode = exitCode;
