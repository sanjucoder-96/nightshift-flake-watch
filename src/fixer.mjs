// Tirion writes the fix. Omega supervises the Tirion process, and Flake Watch keeps an edit
// only if it passes the guardrails here and, later, every test order in the verifier.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FileSubagentSessionStore, LocalSandbox, SubagentSupervisor, buildReconciliationPrompt, createShellSubagentProfile
} from "@future-agi/omega-core";
import { heartbeat, logEvent, readJson, writeAtomic } from "./artifacts.mjs";
import { candidateSnapshot } from "./candidate.mjs";
import { checkChanges, countChangedLines, editLimits, parseRawDiff, reviewScript } from "./guardrails.mjs";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const rules = readFileSync(new URL("./fix-rules.md", import.meta.url), "utf8").trim();
const suiteFileLimit = 200;
const permissionModes = new Set(["fail-on-ask", "allow-and-record", "auto-approve-ask"]);
// Variables Tirion may need to reach its model or Vortex. GitHub credentials never pass.
const providerVariables = new Set([
  "OPENAI_API_KEY", "OPENAI_BASE_URL", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY",
  "OPENROUTER_API_KEY", "OPENROUTER_BASE_URL", "GROQ_API_KEY", "MISTRAL_API_KEY", "DEEPSEEK_API_KEY",
  "XAI_API_KEY", "OLLAMA_HOST", "OLLAMA_BASE_URL", "OLLAMA_API_KEY", "LLAMACPP_BASE_URL", "LLAMA_API_KEY",
  "LMSTUDIO_BASE_URL", "VLLM_BASE_URL", "VLLM_API_KEY", "AZURE_OPENAI_API_KEY", "AZURE_OPENAI_ENDPOINT",
  "AZURE_OPENAI_BASE_URL", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy",
  "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS", "LANG", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME",
  "XDG_CACHE_HOME", "XDG_RUNTIME_DIR"
]);
const blockedVariable = /^(GH_|GITHUB_|FLAKE_WATCH_GITHUB_|SONAR_TOKEN$)/;

function positive(value, fallback) {
  const number = Number(value);
  return value && Number.isFinite(number) && number > 0 ? number : fallback;
}

export function tirionSettings(env = process.env) {
  const permissionMode = env.FLAKE_WATCH_TIRION_PERMISSION_MODE || "fail-on-ask";
  if (!permissionModes.has(permissionMode)) throw new Error("Unknown FLAKE_WATCH_TIRION_PERMISSION_MODE " + permissionMode);
  return {
    bin: env.TIRION_BIN || "tirion",
    timeoutSeconds: positive(env.FLAKE_WATCH_TIRION_TIMEOUT_SECONDS, 600),
    maxRequests: positive(env.FLAKE_WATCH_TIRION_MAX_REQUESTS, 16),
    permissionMode,
    offline: env.FLAKE_WATCH_TIRION_OFFLINE === "1",
    verifierRetries: env.FLAKE_WATCH_TIRION_RETRIES === "0" ? 0 : 1
  };
}

export function tirionEnvironment(env = process.env) {
  const extra = new Set((env.FLAKE_WATCH_TIRION_ENV ?? "").split(",").map(name => name.trim()).filter(Boolean));
  return Object.keys(env).filter(name => !blockedVariable.test(name) &&
    (name.startsWith("TIRION_") || providerVariables.has(name) || extra.has(name)));
}

export function tirionArguments(settings, { workspace, sessionName, resultFile }) {
  return [
    "--cd", workspace, "--in-process", "--mode", "build", "--access", "workspace",
    "--prompt-permission-mode", settings.permissionMode, "--no-subagents", "--no-memory-auto-save",
    "--session-id", sessionName, "--format", "jsonl", "--result-file", resultFile,
    "--timeout", String(settings.timeoutSeconds), "--max-model-requests", String(settings.maxRequests),
    "--quiet", "--prompt", "-"
  ];
}

function gitBinary() {
  return process.env.FLAKE_WATCH_GIT || "/usr/bin/git";
}

// The user's Git configuration (hooks, signing, templates) never applies to the sealed copy.
function git(cwd, args) {
  return execFileSync(gitBinary(), args, {
    cwd, encoding: "utf8", maxBuffer: 8 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", LC_ALL: "C",
      GIT_AUTHOR_NAME: "Flake Watch", GIT_AUTHOR_EMAIL: "flake-watch@localhost",
      GIT_COMMITTER_NAME: "Flake Watch", GIT_COMMITTER_EMAIL: "flake-watch@localhost"
    }
  });
}

function suiteFiles(directory) {
  const files = [];
  const pending = [directory];
  while (pending.length) {
    const current = pending.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const path = join(current, entry.name);
      if (entry.isDirectory()) pending.push(path);
      else if (entry.isFile()) files.push(path);
      else throw new Error("The suite contains a link or special file: " + relative(directory, path));
    }
    if (files.length > suiteFileLimit) throw new Error("The suite has more than " + suiteFileLimit + " files.");
  }
  return files;
}

function stage(workspace) {
  git(workspace, ["add", "--all", "--force", "--", ".", ":(exclude).tirion", ":(exclude).scannerwork"]);
}

// A separate Git repository makes the copy Tirion's whole workspace, even inside this checkout.
export function prepareWorkspace(fixture, workspace, seed) {
  rmSync(workspace, { recursive: true, force: true });
  for (const file of suiteFiles(fixture)) {
    const target = join(workspace, relative(fixture, file));
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(file, target);
  }
  git(workspace, ["-c", "init.defaultBranch=main", "init", "-q"]);
  stage(workspace);
  git(workspace, ["-c", "commit.gpgsign=false", "commit", "-q", "--no-verify", "-m", "Suite before Tirion"]);
  for (const [name, source] of Object.entries(seed ?? {})) copyFileSync(source, join(workspace, name));
}

export function sourcePrefix(fixture, root = process.env.FLAKE_WATCH_REPO_ROOT || projectRoot) {
  const local = relative(resolve(root), resolve(fixture));
  if (!local) return "";
  if (isAbsolute(local) || local === ".." || local.startsWith(".." + sep)) return "";
  return local.split(sep).join("/") + "/";
}

// Every edited script is read before any test runs: test code may only gain lines.
function checkScriptEdits(workspace, entries) {
  for (const [path, text] of entries) {
    const before = git(workspace, ["show", "HEAD:" + path]);
    const problem = reviewScript(path, before, text);
    if (problem) return "Tirion " + problem + " in " + path + ".";
  }
  return null;
}

// Stage everything Tirion left behind, then judge the whole difference from the original suite.
export function captureEdit(workspace, { adapter, prefix }) {
  stage(workspace);
  const entries = parseRawDiff(git(workspace, ["diff", "--cached", "--raw", "-z", "--no-renames", "--no-abbrev"]));
  const changedLines = countChangedLines(git(workspace, ["diff", "--cached", "--numstat", "-z", "--no-renames"]));
  let problem = checkChanges(entries, { adapter });
  if (!problem && changedLines > editLimits.changedLines) {
    problem = "Tirion changed " + changedLines + " lines. At most " + editLimits.changedLines + " may change.";
  }
  const files = entries.map(entry => entry.path);
  const snapshot = problem ? null : candidateSnapshot(workspace, files);
  problem ??= checkScriptEdits(workspace, snapshot.entries);
  const patch = entries.length ? git(workspace, [
    "diff", "--cached", "--no-color", "--no-ext-diff", "--no-renames",
    "--src-prefix=a/" + prefix, "--dst-prefix=b/" + prefix
  ]) : "";
  return { files, digest: snapshot?.digest, changedLines, patch, problem };
}

function show(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text === undefined ? "(not reported)" : text.slice(0, 400);
}

export function buildFixPrompt({ suite, adapter, witnesses, analysis, site }) {
  const [first] = witnesses;
  const lines = [
    "Fix a test-order dependency in the " + suite + " suite.", "",
    "Evidence. Each failure below was reproduced twice in fresh processes, and both tests pass alone:"
  ];
  for (const witness of witnesses.slice(0, 6)) {
    lines.push("- " + witness.victim + " fails right after " + witness.predecessor + ". Expected " +
      show(witness.expected) + ", observed " + show(witness.observed) + ".");
  }
  if (witnesses.length > 6) lines.push("- " + (witnesses.length - 6) + " more orders fail the same way.");
  if (first.test) lines.push("Failing test: " + first.test);
  if (analysis) lines.push("", "Triage agent's reading: " + String(analysis).slice(0, 600));
  if (site) {
    lines.push("", "Static analysis lead, a hint rather than an order: " + site.filename + " line " + site.line +
      (site.statement ? ", `" + site.statement + "`" : "") + ". " + site.reason);
  }
  lines.push("", adapter
    ? "This suite's tests live in cases.mjs and test-cases.json. Do not edit those two files. Fix the code under test."
    : "These tests share one process. Restore the shared state inside the test that changes it, for example with t.after() on the test context. Add lines to a test; never change, move or wrap the lines it has.");
  lines.push("", rules);
  return lines.join("\n");
}

export function parseTranscript(text) {
  const events = [];
  for (const line of String(text ?? "").split("\n")) {
    if (!line.startsWith("{")) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      // A cut-off final line is expected when Tirion is stopped. Keep the earlier events.
    }
  }
  return events;
}

function editedPaths(argumentsValue) {
  const operations = argumentsValue?.operations ?? (argumentsValue?.path ? [argumentsValue] : []);
  return operations.map(operation => operation.path).filter(path => typeof path === "string");
}

export function summarizeTirion(transcript, result) {
  const events = parseTranscript(transcript);
  const header = events.find(event => event.type === "stream_header")?.data ?? {};
  const calls = events.filter(event => event.type === "tool_call_started")
    .map(event => ({ name: event.data?.name, paths: editedPaths(event.data?.arguments) }));
  const usage = result?.usage?.session ?? result?.usage?.turn;
  return {
    session: result?.session_id ?? header.session_id,
    provider: result?.provider ?? header.provider,
    model: result?.effective_model ?? header.model,
    outcome: result?.outcome?.status,
    exitCode: result?.exit_code,
    finalText: typeof result?.final_text === "string" ? result.final_text.slice(0, 600) : undefined,
    error: typeof result?.error === "string" ? result.error.slice(0, 600) : undefined,
    toolCalls: calls,
    edits: calls.filter(call => call.name === "apply_patch" || call.name === "write_file").length,
    tokens: usage ? { input: usage.input_tokens, output: usage.output_tokens } : undefined
  };
}

async function superviseTirion({ settings, workspace, sessionName, resultFile, prompt, runDirectory, runId, logFile, attempt, onStart }) {
  const store = new FileSubagentSessionStore(join(runDirectory, "tirion-sessions.json"));
  const supervisor = new SubagentSupervisor({ store, supervisorId: "flake-watch-" + runId, maxConcurrent: 1, maxDepth: 1 });
  const timeoutMs = (settings.timeoutSeconds + 60) * 1000;
  const sandbox = new LocalSandbox({
    mode: "local", root: workspace, inheritEnv: false, secretEnv: tirionEnvironment(),
    commandAllowlist: [settings.bin], timeoutMs, maxOutputBytes: 8 * 1024 * 1024
  });
  try {
    await supervisor.sweepStaleSessions("Flake Watch restarted while Tirion was working. That attempt was abandoned.");
    const profile = createShellSubagentProfile({
      id: "tirion-fixer", name: "Tirion fixer", runtime: "code-agent", command: settings.bin,
      args: tirionArguments(settings, { workspace, sessionName, resultFile }),
      env: settings.offline ? { TIRION_OFFLINE: "1" } : {}, timeoutMs,
      description: "Writes one fix for a confirmed test-order failure in a sealed copy of the suite."
    });
    const session = await supervisor.start({
      task: prompt, profile, sandbox, cwd: workspace, timeoutMs,
      parent: { runId, workflowNodeId: "fix", sessionId: sessionName }, metadata: { tirionSession: sessionName }
    });
    onStart(session.id);
    const stop = heartbeat(logFile, "fix-waiting", { attempt, tirionSession: sessionName });
    try {
      return await supervisor.wait(session.id);
    } finally {
      stop();
    }
  } finally {
    await sandbox.dispose();
    supervisor.dispose();
  }
}

function updateAttempt(file, attempt, fields) {
  const attempts = readJson(file) ?? [];
  const index = attempts.findIndex(item => item.attempt === attempt);
  if (index < 0) attempts.push({ attempt, ...fields });
  else attempts[index] = { ...attempts[index], ...fields };
  writeAtomic(file, JSON.stringify(attempts, null, 2));
  return attempts;
}

function listProcesses() {
  try {
    const output = execFileSync("/bin/ps", ["-ww", "-eo", "pid=,args="], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return output.split("\n").map(line => line.trim()).filter(Boolean).map(line => {
      const space = line.indexOf(" ");
      return { pid: Number(line.slice(0, space)), args: line.slice(space + 1) };
    });
  } catch {
    return [];
  }
}

// Pulling the plug on Flake Watch leaves Tirion running in its copy. Stop it before the next attempt.
export function stopOrphans(workspace, list = listProcesses) {
  const marker = "--cd " + workspace + " ";
  const stopped = [];
  for (const { pid, args } of list()) {
    if (pid === process.pid || !args.includes(marker)) continue;
    try {
      process.kill(pid, "SIGTERM");
      stopped.push(pid);
    } catch {
      // The process ended on its own.
    }
  }
  return stopped;
}

// Attempts abandoned by a crash are marked here, so a restart starts the next one fresh.
export function settleAbandoned(directory, logFile) {
  const file = join(directory, "tirion-attempts.json");
  const attempts = readJson(file) ?? [];
  for (const item of attempts.filter(entry => entry.status === "starting" || entry.status === "running")) {
    const stopped = stopOrphans(join(directory, item.workspace));
    updateAttempt(file, item.attempt, { status: "abandoned", reason: "The worker stopped before Tirion finished.", stoppedProcesses: stopped });
    if (logFile) logEvent(logFile, "fix-abandoned", { attempt: item.attempt, stoppedProcesses: stopped });
  }
  return readJson(file) ?? [];
}

function seedFrom(directory, fix) {
  if (!fix?.workspace) return undefined;
  return Object.fromEntries(fix.files.map(name => [name, join(directory, fix.workspace, name)]));
}

// One supervised Tirion run in a fresh sealed copy. Returns the fix record it produced.
export async function tirionAttempt(context, { trigger, handoff, base }) {
  const { fixture, directory, runDirectory, runId, cycle, logFile, scan, suite } = context;
  const settings = tirionSettings();
  const attemptsFile = join(directory, "tirion-attempts.json");
  const attempt = settleAbandoned(directory, logFile).length + 1;
  const workspace = join(directory, "candidate-a" + attempt);
  const sessionName = ("flake-watch-" + runId + "-c" + cycle + "-a" + attempt).replaceAll(/[^\w.-]/g, "-").slice(0, 120);
  const resultFile = join(directory, "tirion-a" + attempt + ".result.json");
  const adapter = existsSync(join(fixture, "test-cases.json"));
  updateAttempt(attemptsFile, attempt, { trigger, status: "starting", workspace: basename(workspace), tirionSession: sessionName });
  prepareWorkspace(fixture, workspace, seedFrom(directory, base));
  const task = buildFixPrompt({ suite, adapter, witnesses: scan.witnesses, analysis: context.analysis, site: scan.diagnosis?.site });
  const prompt = handoff
    ? buildReconciliationPrompt(handoff, task + "\n\nYour previous change is already applied in this folder. Improve it.") +
      "\n\nIf your tools cannot run commands in this folder, say in one sentence why your change answers the finding. " +
      "Flake Watch runs every order again, and SonarQube checks the pull request again."
    : task;
  writeAtomic(join(directory, "tirion-a" + attempt + ".prompt.md"), prompt + "\n");
  logEvent(logFile, "fix-in-flight", { attempt, trigger, tirionSession: sessionName });
  const finished = await superviseTirion({
    settings, workspace, sessionName, resultFile, prompt, runDirectory, runId, logFile, attempt,
    onStart: omegaSession => {
      updateAttempt(attemptsFile, attempt, { status: "running", omegaSession });
      logEvent(logFile, "fix-running", { attempt, omegaSession });
    }
  });
  const run = finished.result;
  writeFileSync(join(directory, "tirion-a" + attempt + ".jsonl"), run?.stdout ?? "");
  const tirion = summarizeTirion(run?.stdout, readJson(resultFile));
  updateAttempt(attemptsFile, attempt, {
    status: finished.status, exitCode: run?.exitCode, durationMs: run?.durationMs, session: tirion.session
  });
  const record = { attempt, trigger, workspace: basename(workspace), tirion, requested: true, handoff };
  if (finished.status !== "succeeded") {
    rmSync(join(workspace, ".git"), { recursive: true, force: true });
    const reason = tirion.error ?? run?.stderr?.trim().split("\n").at(-1) ?? finished.error;
    return { ...record, status: "needs-review", files: [], reason: "Tirion did not finish (" + finished.status + "). " + (reason ?? "") };
  }
  const edit = captureEdit(workspace, { adapter, prefix: sourcePrefix(fixture) });
  rmSync(join(workspace, ".git"), { recursive: true, force: true });
  writeAtomic(join(directory, "tirion-a" + attempt + ".patch"), edit.patch);
  return {
    ...record, status: edit.problem ? "rejected" : "candidate", files: edit.files, digest: edit.digest,
    changedLines: edit.changedLines, patch: "tirion-a" + attempt + ".patch", reason: edit.problem ?? undefined
  };
}

export function saveFix(directory, fix) {
  writeAtomic(join(directory, "fix.json"), JSON.stringify(fix, null, 2));
  if (fix.status === "candidate") {
    writeAtomic(join(directory, "candidate.patch"), readFileSync(join(directory, fix.patch), "utf8"));
  }
  return fix;
}

// The first fix of a cycle. A saved fix is never requested twice.
export async function requestFix(context) {
  const saved = readJson(join(context.directory, "fix.json"));
  if (saved) return saved;
  const { diagnosis } = context.scan;
  if (diagnosis.action !== "propose") {
    return saveFix(context.directory, { status: diagnosis.action, requested: false, files: [], reason: diagnosis.reason });
  }
  try {
    return saveFix(context.directory, await tirionAttempt(context, { trigger: "triage" }));
  } catch (error) {
    if (error.code === "ENOENT" || /link or special file|more than/.test(error.message)) {
      return saveFix(context.directory, { status: "needs-review", requested: false, files: [], reason: error.message });
    }
    throw error;
  }
}

export { projectRoot };
