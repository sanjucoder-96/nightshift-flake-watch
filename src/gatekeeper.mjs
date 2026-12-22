// The gatekeeper puts a verified fix on its own branch and opens a pull request. It merges that
// branch into the staging branch only after SonarQube's quality gate passes on the pull request.
// It never merges into the base branch: a person reviews staging in the morning.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { makeVerifiedHandoff } from "@future-agi/omega-core";
import { heartbeat, logEvent, readJson, writeAtomic } from "./artifacts.mjs";
import { projectRoot, sourcePrefix } from "./fixer.mjs";
import { reviewedSnapshot } from "./candidate.mjs";
import { githubClient } from "./github.mjs";
import { pullRequestFindings } from "./quality.mjs";

const baseBranch = "main";
const stagingBranch = "night-shift/staging";

function number(value, fallback) {
  const parsed = Number(value);
  return value !== undefined && value !== "" && Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function gateSettings(env = process.env) {
  const name = env.FLAKE_WATCH_GIT_NAME?.trim();
  const email = env.FLAKE_WATCH_GIT_EMAIL?.trim();
  const settings = {
    identity: name || email ? { name, email } : undefined,
    repository: env.FLAKE_WATCH_GITHUB_REPO ?? "",
    token: env.FLAKE_WATCH_GITHUB_TOKEN ?? "",
    api: (env.FLAKE_WATCH_GITHUB_API || "https://api.github.com").replace(/\/$/, ""),
    sonarApi: env.FLAKE_WATCH_SONAR_API || "https://sonarcloud.io",
    project: env.SONAR_PROJECT_KEY ?? "",
    base: env.FLAKE_WATCH_PR_BASE || baseBranch,
    staging: env.FLAKE_WATCH_STAGING_BRANCH || stagingBranch,
    repoRoot: resolve(env.FLAKE_WATCH_REPO_ROOT || projectRoot),
    checkName: env.FLAKE_WATCH_SONAR_CHECK || "SonarCloud Code Analysis",
    waitMs: number(env.FLAKE_WATCH_GATE_WAIT_MINUTES, 12) * 60_000,
    pollMs: number(env.FLAKE_WATCH_GATE_POLL_SECONDS, 20) * 1000,
    repairs: number(env.FLAKE_WATCH_SONAR_REPAIRS, 1),
    merge: env.FLAKE_WATCH_MERGE !== "off"
  };
  let reason;
  if (!settings.repository && !settings.token) {
    reason = "Pull requests are off. Set FLAKE_WATCH_GITHUB_REPO and FLAKE_WATCH_GITHUB_TOKEN to open them.";
  } else if (!/^[\w.-]+\/[\w.-]+$/.test(settings.repository)) {
    reason = "Set FLAKE_WATCH_GITHUB_REPO to owner/name.";
  } else if (!settings.token) {
    reason = "Set FLAKE_WATCH_GITHUB_TOKEN to a token that can push branches and open pull requests in " + settings.repository + ".";
  } else if (!settings.project) {
    reason = "Set SONAR_PROJECT_KEY so the gatekeeper can find SonarQube's check on each pull request.";
  } else if (settings.staging !== stagingBranch) {
    reason = "FLAKE_WATCH_STAGING_BRANCH must differ from the base. Only " + stagingBranch + " is allowed.";
  } else if (settings.base !== baseBranch) {
    reason = "FLAKE_WATCH_PR_BASE must be " + baseBranch + ".";
  } else if (env.FLAKE_WATCH_MERGE && !["on", "off"].includes(env.FLAKE_WATCH_MERGE)) {
    reason = "Set FLAKE_WATCH_MERGE to on or off.";
  }
  if (!reason && settings.identity && !validIdentity(settings.identity)) {
    reason = "Set both FLAKE_WATCH_GIT_NAME and FLAKE_WATCH_GIT_EMAIL with a GitHub noreply address.";
  }
  return { ...settings, ready: !reason, reason };
}

function validIdentity({ name, email }) {
  return name && !/[<>\r\n]/.test(name) && /^(?:[0-9]+\+)?[a-zA-Z0-9-]+@users\.noreply\.github\.com$/.test(email);
}

function sonarLink(check, origin, project) {
  try {
    const location = new URL(check.details_url);
    return location.origin === origin && location.searchParams.get("id") === project ? location.searchParams : null;
  } catch {
    return null;
  }
}

// SonarQube Cloud's own GitHub App reports the gate. Only its analysis of this pull request at this exact
// commit counts. A branch analysis of the same commit is not the pull request's gate.
export function sonarVerdict(checks, settings, pullNumber, sha) {
  const origin = new URL(settings.sonarApi).origin;
  const sonar = checks.filter(check => check.app?.slug === "sonarqubecloud" && check.name === settings.checkName &&
    check.head_sha === sha && sonarLink(check, origin, settings.project));
  const matches = sonar.filter(check => sonarLink(check, origin, settings.project).get("pullRequest") === String(pullNumber));
  if (!matches.length) {
    return { status: "pending", reason: sonar.length
      ? "SonarQube has analyzed this commit, but not yet as pull request #" + pullNumber + ". A branch analysis does not count."
      : "No SonarQube check on this commit yet." };
  }
  const [check] = matches.sort((a, b) => b.id - a.id);
  const evidence = { checkId: check.id, pullRequest: pullNumber, sha, title: check.output?.title, url: check.details_url };
  if (check.status !== "completed") return { ...evidence, status: "pending" };
  if (check.conclusion === "success" && /^Quality Gate passed/.test(check.output?.title ?? "")) return { ...evidence, status: "OK" };
  if (check.conclusion === "failure") return { ...evidence, status: "ERROR" };
  return { ...evidence, status: "unknown", conclusion: check.conclusion };
}

async function waitForGate(client, settings, sha, pullNumber, logFile) {
  const deadline = Date.now() + settings.waitMs;
  const stop = heartbeat(logFile, "gate-waiting", { pr: pullNumber, sha });
  try {
    for (;;) {
      const verdict = sonarVerdict(await client.checkRuns(sha, settings.checkName), settings, pullNumber, sha);
      if (verdict.status !== "pending" || Date.now() + settings.pollMs > deadline) return verdict;
      await delay(settings.pollMs);
    }
  } finally {
    stop();
  }
}

export function branchName(suite, key) {
  const slug = String(suite).toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-|-$/g, "").slice(0, 40) || "suite";
  return "flake-watch/" + slug + "-" + key;
}

const plain = value => (typeof value === "string" ? value : JSON.stringify(value) ?? "").replaceAll("`", "'").slice(0, 300);

function pullRequestText(context, fix, verification, settings) {
  const [first] = context.scan.witnesses;
  const tirion = fix.tirion ?? {};
  const title = "Flake Watch: " + first.victim + " fails after " + first.predecessor + " in " + context.suite;
  const body = [
    "Flake Watch found a test-order dependency in `" + context.suite + "`, and Tirion wrote this fix.", "",
    "**Evidence.** `" + plain(first.victim) + "` passed alone, then failed twice right after `" + plain(first.predecessor) +
      "`. Expected `" + plain(first.expected) + "`, observed `" + plain(first.observed) + "`.",
    "**Tirion.** Session `" + plain(tirion.session) + "` (" + plain(tirion.model) + ") changed " +
      fix.files.map(name => "`" + plain(name) + "`").join(", ") + ". Its note: " + plain(tirion.finalText ?? "none") + "",
    "**Order matrix.** All " + verification.pairsChecked + " ordered pairs passed on the patched copy. Before the fix, " +
      context.scan.witnesses.length + " failed.",
    "**Gate.** Flake Watch merges this branch into `" + settings.staging + "` only after SonarQube's quality gate passes on this pull request. It never merges into `" + settings.base + "`.", "",
    "Shift `" + plain(context.runId) + "`, cycle " + context.cycle + ". A person decides whether to merge this pull request."
  ].join("\n");
  return { title: title.slice(0, 200), body };
}

function describeFindings({ conditions, issues, hotspots }) {
  const lines = [
    ...conditions.map(item => "Gate condition " + item.metricKey + " is " + item.actualValue + " (limit " + item.errorThreshold + ")"),
    ...issues.map(item => item.path + ":" + (item.line ?? "?") + " " + item.rule + " " + item.message),
    ...hotspots.map(item => item.path + ":" + (item.line ?? "?") + " security hotspot " + item.rule + " " + item.message)
  ];
  return lines.slice(0, 20).join("\n") || "SonarQube listed no issue. Check the gate conditions on the dashboard.";
}

const changedCandidate = "The candidate is missing or differs from the verified files. Repeat verification before publishing.";

function fixFiles(directory, fix, verification, prefix) {
  const snapshot = reviewedSnapshot(directory, fix);
  if (!snapshot || snapshot.digest !== verification.digest) return null;
  return Object.fromEntries(snapshot.entries.map(([name, text]) => [prefix + name, text]));
}

async function staleFile(client, context, fix, prefix, baseSha) {
  for (const name of fix.files) {
    const path = prefix + name;
    if (await client.fileText(path, baseSha) !== readFileSync(join(context.fixture, name), "utf8")) {
      return path + " on main differs from the scanned copy. Push or pull, then run again.";
    }
  }
  return null;
}

async function sameContent(client, files, ref) {
  for (const [path, text] of Object.entries(files)) {
    if (await client.fileText(path, ref) !== text) return false;
  }
  return true;
}

async function placeBranch(client, { branch, baseSha, files, message, logFile }) {
  let head = await client.branchSha(branch);
  if (!head) {
    head = await client.commit({ parent: baseSha, files, message });
    await client.createBranch(branch, head);
  } else if (!(await sameContent(client, files, head))) {
    head = await client.commit({ parent: head, files, message });
    await client.moveBranch(branch, head);
  } else {
    return head;
  }
  logEvent(logFile, "branch-pushed", { branch, sha: head });
  return head;
}

// Some networks block Sonar's Web API. Use annotations from the exact failed PR
// check as repair hints only. They never replace the quality gate verdict.
export async function repairFindings(client, settings, verdict) {
  const findings = await pullRequestFindings(settings.sonarApi, settings.project, verdict.pullRequest);
  if (findings.issues.length || findings.hotspots.length || !verdict.checkId) return findings;
  const annotations = await client.checkAnnotations(verdict.checkId).catch(() => []);
  for (const item of annotations) {
    if (!item.path || !item.title) continue;
    findings.issues.push({
      path: item.path, line: item.start_line, rule: "SonarQube", message: plain(item.title)
    });
  }
  return findings;
}

async function repairRound(context, record, { client, settings, pull, head, repair, prefix, failed }) {
  const findings = await repairFindings(client, settings, failed);
  const handoff = makeVerifiedHandoff({ verified: false, refutation: {
    role: "SonarQube quality gate", reason: "The quality gate failed on pull request #" + pull.number + ".",
    evidence: describeFindings(findings)
  } });
  logEvent(context.logFile, "handoff", { from: "SonarQube quality gate", to: "Tirion", reason: handoff.refutation.reason });
  const repaired = await repair(handoff);
  const round = { findings, repairAttempt: repaired.fix.attempt, repairStatus: repaired.verification.status };
  if (repaired.verification.status !== "verified") {
    record.rounds.push(round);
    return { head };
  }
  const files = fixFiles(context.directory, repaired.fix, repaired.verification, prefix);
  const reason = files ? await staleFile(client, context, repaired.fix, prefix, record.baseSha) : changedCandidate;
  if (reason) {
    record.rounds.push({ ...round, reason });
    return { reason };
  }
  const message = "Address SonarQube findings on #" + pull.number + " (Tirion session " + repaired.fix.tirion?.session + ")";
  const next = await placeBranch(client, { branch: record.branch, baseSha: head, files, message, logFile: context.logFile });
  const verdict = await waitForGate(client, settings, next, pull.number, context.logFile);
  record.rounds.push({ ...round, head: next, verdict });
  return { head: next, verdict, files };
}

const short = sha => String(sha ?? "unknown").slice(0, 12);

// Merge only what was verified and gated: the pull request must still be open from the fix branch into
// the base branch, point at the gated commit, and change nothing but the verified files.
async function confirmPullRequest(client, settings, { number, branch, head, files }) {
  const pull = await client.pullRequest(number);
  if (pull.state !== "open") return "Pull request #" + number + " is " + pull.state + ", so its gate no longer applies.";
  // GitHub ignores case in owner and repository names, and replies with its own spelling.
  const source = String(pull.head?.repo?.full_name).toLowerCase();
  if (pull.base?.ref !== settings.base || pull.head?.ref !== branch || source !== settings.repository.toLowerCase()) {
    return "Pull request #" + number + " no longer runs from " + branch + " into " + settings.base + ".";
  }
  if (pull.head.sha !== head) {
    return "Someone pushed to " + branch + " after Flake Watch verified it. SonarQube passed " + short(head) +
      ", but pull request #" + number + " now points at " + short(pull.head.sha) + ". A person needs to look.";
  }
  const changed = await client.changedFiles(settings.base, head);
  const verified = Object.keys(files);
  const paths = new Set(changed);
  if (changed.length !== verified.length || !verified.every(path => paths.has(path))) {
    changed.sort((a, b) => a.localeCompare(b));
    verified.sort((a, b) => a.localeCompare(b));
    return "Pull request #" + number + " changes " + changed.join(", ") + ", not only the verified " + verified.join(", ") + ".";
  }
  if (!(await sameContent(client, files, head))) return "The gated commit differs from the verified files.";
  return null;
}

async function runGate(context, settings, repair, record) {
  const { directory, fixture, logFile } = context;
  const fix = readJson(join(directory, "fix.json"));
  const verification = readJson(join(directory, "verification.json"));
  const prefix = sourcePrefix(fixture, settings.repoRoot);
  if (!prefix) {
    return { ...record, status: "unconfigured", reason: "The suite is outside FLAKE_WATCH_REPO_ROOT, so it has no path in " + settings.repository + "." };
  }
  const client = githubClient(settings);
  const baseSha = await client.branchSha(settings.base);
  if (!baseSha) return { ...record, status: "error", reason: "The base branch " + settings.base + " does not exist." };
  record.baseSha = baseSha;
  const stale = await staleFile(client, context, fix, prefix, baseSha);
  if (stale) return { ...record, status: "stale-base", reason: stale };
  let pull = await client.pullRequestFor(settings.repository.split("/")[0], record.branch);
  if (pull?.state === "closed" && !pull.merged_at) {
    return { ...record, status: "closed", pr: { number: pull.number, url: pull.html_url }, reason: "A reviewer closed this fix's pull request. Flake Watch leaves it closed." };
  }
  const { title, body } = pullRequestText(context, fix, verification, settings);
  let files = fixFiles(directory, fix, verification, prefix);
  if (!files) return { ...record, status: "held", reason: changedCandidate };
  let head = await placeBranch(client, { branch: record.branch, baseSha, files, message: title, logFile });
  pull ??= await client.openPullRequest({ title, body, head: record.branch, base: settings.base, maintainer_can_modify: false });
  record.pr = { number: pull.number, url: pull.html_url };
  logEvent(logFile, "pull-request", { ...record.pr, branch: record.branch, head });
  let verdict = await waitForGate(client, settings, head, pull.number, logFile);
  record.rounds.push({ head, verdict });
  if (verdict.status === "ERROR" && repair && settings.repairs > 0) {
    const result = await repairRound(context, record, { client, settings, pull, head, repair, prefix, failed: verdict });
    if (result.reason) return { ...record, status: "held", reason: result.reason };
    head = result.head;
    verdict = result.verdict ?? verdict;
    files = result.files ?? files;
  }
  Object.assign(record, { head, check: verdict });
  return settleGate(client, settings, { record, pull, head, files, verdict, baseSha });
}

function pendingReason(settings, pull, verdict) {
  const minutes = settings.waitMs / 60_000;
  return "SonarQube had not reported on pull request #" + pull.number + " within " + minutes + (minutes === 1 ? " minute. " : " minutes. ") +
    (verdict.reason ? verdict.reason + " " : "") + "The next visit checks again.";
}

// After the gate: merge the gated commit into staging, or say why the fix stays out.
async function settleGate(client, settings, { record, pull, head, files, verdict, baseSha }) {
  if (verdict.status === "pending") return { ...record, status: "pending", reason: pendingReason(settings, pull, verdict) };
  if (verdict.status !== "OK") return { ...record, status: "held", reason: "SonarQube's quality gate did not pass, so the fix stays out of " + settings.staging + "." };
  const stale = { ...record, status: "stale-base", reason: "main moved after the base was checked. Scan and verify again." };
  if (await client.branchSha(baseBranch) !== baseSha) return stale;
  if (!settings.merge) return { ...record, status: "passed", reason: "The gate passed. Merging is off, so the pull request waits for a person." };
  const moved = await confirmPullRequest(client, settings, { number: pull.number, branch: record.branch, head, files });
  if (moved) return { ...record, status: "held", reason: moved + " The fix stays out of " + settings.staging + "." };
  if (!(await client.branchSha(stagingBranch))) await client.createBranch(stagingBranch, baseSha);
  if (await client.branchSha(baseBranch) !== baseSha) return stale;
  // Merge the exact commit that was verified and gated, never whatever the branch points at by now.
  const merged = await client.merge(stagingBranch, head, "Merge gated Flake Watch fix #" + pull.number + " (" + short(head) + ") into " + settings.staging, { baseSha, files });
  if (merged.status === 409) return { ...record, status: "held", reason: "The fix conflicts with " + settings.staging + ". A person needs to merge it." };
  return { ...record, status: "merged", mergeSha: merged.sha, mergedHead: head, reason: "SonarQube passed. The fix is on " + settings.staging + " for review." };
}

function saveGate(file, record) {
  writeAtomic(file, JSON.stringify(record, null, 2));
  return record;
}

export async function gateFix(context, { repair } = {}) {
  const file = join(context.directory, "gate.json");
  const saved = readJson(file);
  if (saved && saved.status !== "in-progress") return saved;
  const verification = readJson(join(context.directory, "verification.json"));
  if (verification.status !== "verified") {
    return saveGate(file, { status: "skipped", reason: "Only a verified fix goes to a pull request." });
  }
  const settings = gateSettings();
  if (!settings.ready) return saveGate(file, { status: "unconfigured", reason: settings.reason });
  const record = {
    status: "in-progress", repository: settings.repository, base: settings.base, staging: settings.staging,
    branch: branchName(context.suite, context.failureKey), rounds: []
  };
  saveGate(file, record);
  logEvent(context.logFile, "gate-in-flight", { branch: record.branch });
  try {
    return saveGate(file, await runGate(context, settings, repair, record));
  } catch (error) {
    return saveGate(file, { ...record, status: "error", reason: String(error.message).slice(0, 300) });
  }
}
