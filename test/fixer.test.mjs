import assert from "node:assert/strict";
import { verifyCandidate } from "../src/verifier.mjs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  buildFixPrompt, captureEdit, prepareWorkspace, settleAbandoned, sourcePrefix, stopOrphans, summarizeTirion,
  tirionArguments, tirionEnvironment, tirionSettings
} from "../src/fixer.mjs";
import { root } from "../test-support/stand-ins.mjs";

function scratch(context) {
  const directory = mkdtempSync(join(root, ".test-fixer-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test("Tirion gets its own settings and never a GitHub or SonarQube credential", () => {
  const env = {
    TIRION_VORTEX_TOKEN: "v", LLAMACPP_BASE_URL: "http://127.0.0.1:8080/v1", OPENAI_API_KEY: "o", HOME: "/home/a",
    GITHUB_TOKEN: "g", GH_TOKEN: "g", FLAKE_WATCH_GITHUB_TOKEN: "g", SONAR_TOKEN: "s", AWS_SECRET_ACCESS_KEY: "a",
    EXTRA_SETTING: "x", FLAKE_WATCH_TIRION_ENV: "EXTRA_SETTING,GITHUB_TOKEN"
  };
  assert.deepEqual(tirionEnvironment(env).sort(), ["EXTRA_SETTING", "LLAMACPP_BASE_URL", "OPENAI_API_KEY", "TIRION_VORTEX_TOKEN"]);
  const settings = tirionSettings({});
  assert.deepEqual([settings.bin, settings.timeoutSeconds, settings.permissionMode, settings.offline, settings.verifierRetries],
    ["tirion", 600, "fail-on-ask", false, 1]);
  assert.equal(tirionSettings({ FLAKE_WATCH_TIRION_OFFLINE: "1" }).offline, true);
  assert.throws(() => tirionSettings({ FLAKE_WATCH_TIRION_PERMISSION_MODE: "yolo" }), /Unknown/);
  const args = tirionArguments(settings, { workspace: "/w", sessionName: "s", resultFile: "/r.json" });
  assert.deepEqual(args.slice(0, 8), ["--cd", "/w", "--in-process", "--mode", "build", "--access", "workspace", "--prompt-permission-mode"]);
  assert.deepEqual(args.slice(-2), ["--prompt", "-"]);
});

test("the sealed copy is its own repository and the captured patch has project paths", context => {
  const directory = scratch(context);
  const workspace = join(directory, "candidate");
  prepareWorkspace(join(root, "fixture"), workspace);
  const file = join(workspace, "retry-policy.mjs");
  writeFileSync(file, readFileSync(file, "utf8").replace("Object.assign(defaultPolicy", "Object.assign({}, defaultPolicy"));
  const edit = captureEdit(workspace, { adapter: true, prefix: sourcePrefix(join(root, "fixture"), root) });
  assert.deepEqual([edit.files, edit.changedLines, edit.problem], [["retry-policy.mjs"], 2, null]);
  assert.match(edit.patch, /^--- a\/fixture\/retry-policy\.mjs$/m);
  writeFileSync(join(workspace, "helper.mjs"), "export {};\n");
  assert.match(captureEdit(workspace, { adapter: true, prefix: "fixture/" }).problem, /added helper\.mjs/);
  assert.equal(sourcePrefix("/elsewhere/suite", root), "");
});

test("a suite with a link is refused before Tirion sees it", context => {
  const directory = scratch(context);
  const suite = join(directory, "suite");
  mkdirSync(suite);
  writeFileSync(join(suite, "a.test.mjs"), "");
  symlinkSync("/etc/passwd", join(suite, "b.mjs"));
  assert.throws(() => prepareWorkspace(suite, join(directory, "copy")), /link or special file/);
});

test("weakening a native test is caught by the capture", context => {
  const directory = scratch(context);
  const workspace = join(directory, "candidate");
  prepareWorkspace(join(root, "examples", "dayjs"), workspace);
  const file = join(workspace, "french.test.mjs");
  writeFileSync(file, readFileSync(file, "utf8").replace('"mars"', '"March"'));
  assert.match(captureEdit(workspace, { adapter: false, prefix: "examples/dayjs/" }).problem,
    /^Tirion changed, moved or removed the line `assert\.equal\(dayjs\("2026-03-15"\)\.format\("MMMM"\), "mars"\);` of the test "format a French invoice" in french\.test\.mjs\.$/);
});

test("the prompt carries the evidence, the lead as a hint and the rules", () => {
  const witnesses = [{ predecessor: "french", victim: "english", expected: "March", observed: "mars", test: "english.test.mjs" }];
  const site = { filename: "french.test.mjs", line: 6, statement: 'dayjs.locale("fr");', reason: "The locale is global." };
  const prompt = buildFixPrompt({ suite: "dayjs", adapter: false, witnesses, analysis: "Locale leaks.", site });
  assert.match(prompt, /english fails right after french\. Expected March, observed mars\./);
  assert.match(prompt, /a hint rather than an order: french\.test\.mjs line 6/);
  assert.match(prompt, /t\.after\(\)/);
  assert.match(prompt, /Never skip, delete, focus or weaken a test/);
});

test("Tirion's transcript and result file are summarized, even when cut off", () => {
  const transcript = [
    JSON.stringify({ type: "stream_header", data: { session_id: "sess_1", provider: "llamacpp", model: "qwen3-4b" } }),
    JSON.stringify({ type: "tool_call_started", data: { name: "read_slice", arguments: { path: "a.mjs" } } }),
    JSON.stringify({ type: "tool_call_started", data: { name: "apply_patch", arguments: { operations: [{ path: "a.mjs" }] } } }),
    '{"type":"text_del'
  ].join("\n");
  const summary = summarizeTirion(transcript, { outcome: { status: "completed" }, exit_code: 0, final_text: "Fixed a.mjs." });
  assert.deepEqual([summary.session, summary.model, summary.edits, summary.finalText], ["sess_1", "qwen3-4b", 1, "Fixed a.mjs."]);
  assert.deepEqual(summary.toolCalls, [{ name: "read_slice", paths: ["a.mjs"] }, { name: "apply_patch", paths: ["a.mjs"] }]);
});

test("a restart stops the Tirion process a crash left in its copy and marks the attempt abandoned", async context => {
  const directory = scratch(context);
  const workspace = join(directory, "candidate-a1");
  mkdirSync(workspace);
  const orphan = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "--", "--cd", workspace, "--quiet"], { stdio: "ignore" });
  context.after(() => orphan.kill("SIGKILL"));
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "--", "--cd", workspace + "-other", "--quiet"], { stdio: "ignore" });
  context.after(() => other.kill("SIGKILL"));
  await new Promise(resolve => setTimeout(resolve, 200));
  writeFileSync(join(directory, "tirion-attempts.json"), JSON.stringify([{ attempt: 1, status: "running", workspace: "candidate-a1" }]));
  const [attempt] = settleAbandoned(directory);
  assert.equal(attempt.status, "abandoned");
  assert.deepEqual(attempt.stoppedProcesses, [orphan.pid]);
  const [, signal] = await once(orphan, "exit");
  assert.equal(signal, "SIGTERM");
  assert.equal(other.exitCode, null);
  assert.deepEqual(stopOrphans(workspace, () => [{ pid: process.pid, args: "node --cd " + workspace + " x" }]), []);
});

test("verification requires unchanged reviewed content before and after running the matrix", context => {
  const directory = scratch(context);
  const workspace = join(directory, "candidate");
  prepareWorkspace(join(root, "fixture"), workspace);
  const file = join(workspace, "retry-policy.mjs");
  const source = readFileSync(file, "utf8").replace("Object.assign(defaultPolicy", "Object.assign({}, defaultPolicy");
  const selfEditing = 'import { appendFileSync } from "node:fs";\nappendFileSync(new URL(import.meta.url), "// changed\\n");\n' + source;
  writeFileSync(file, selfEditing);
  const edit = captureEdit(workspace, { adapter: true, prefix: "fixture/" });
  assert.equal(edit.problem, null);
  const fix = { ...edit, status: "candidate", workspace: "candidate" };
  assert.equal(verifyCandidate(directory, fix).status, "needs-review");
  assert.ok(readFileSync(file, "utf8").includes("// changed\n"));
  writeFileSync(file, source);
  assert.equal(verifyCandidate(directory, fix).status, "needs-review");
  assert.equal(verifyCandidate(directory, { ...fix, digest: undefined }).status, "needs-review");
});
