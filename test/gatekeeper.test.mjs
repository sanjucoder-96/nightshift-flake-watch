import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { branchName, gateSettings, repairFindings, sonarVerdict } from "../src/gatekeeper.mjs";
import { runCycle } from "../src/workflow.mjs";
import { startGitHub } from "../test-support/github.mjs";
import { assignFix, setEnv, standIns, suiteFiles } from "../test-support/stand-ins.mjs";

const spread = { path: "retry-policy.mjs", search: "Object.assign({}, defaultPolicy, overrides)", replace: "{ ...defaultPolicy, ...overrides }" };
const findings = {
  issues: [{ component: "night_flake:fixture/retry-policy.mjs", line: 4, rule: "javascript:S6661", message: "Use an object spread instead of Object.assign" }],
  conditions: [{ metricKey: "new_violations", actualValue: "1", errorThreshold: "0", status: "ERROR" }]
};

async function gated(context, { verdicts, attempts = [{ edits: [assignFix] }, { edits: [spread] }], files = suiteFiles("fixture"), env = {}, ...more }) {
  const github = await startGitHub({ repository: "night/flake", project: "night_flake", files, verdicts, findings, ...more });
  context.after(() => github.close());
  const doubles = await standIns(context, { attempts });
  useGitHub(context, github, env);
  return { github, doubles };
}

function useGitHub(context, github, env = {}) {
  setEnv(context, {
    FLAKE_WATCH_GITHUB_REPO: "night/flake", FLAKE_WATCH_GITHUB_TOKEN: "test-token", FLAKE_WATCH_GITHUB_API: github.url,
    FLAKE_WATCH_SONAR_API: github.url, SONAR_PROJECT_KEY: "night_flake", FLAKE_WATCH_GATE_POLL_SECONDS: "0",
    FLAKE_WATCH_GATE_WAIT_MINUTES: "1", ...env
  });
}

const original = suiteFiles("fixture")["fixture/retry-policy.mjs"];

test("a fix that passes SonarQube on its pull request is merged into staging, never into main", async context => {
  const { github, doubles } = await gated(context, { verdicts: ["success"] });
  const handoff = await runCycle(doubles.cycleOptions("fixture"));
  const gate = doubles.read(1, "gate.json");
  assert.equal(gate.status, "merged");
  assert.match(handoff.note, /SonarQube's gate on pull request #1\. It is on night-shift\/staging/);
  assert.deepEqual(github.pulls.map(pull => [pull.number, pull.base.ref, pull.head.ref]), [[1, "main", gate.branch]]);
  assert.match(gate.branch, /^flake-watch\/fixture-[0-9a-f]{12}$/);
  assert.match(github.pulls[0].body, /Tirion wrote this fix/);
  assert.match(github.pulls[0].body, /sess_fake0001/);
  assert.equal(github.fileAt("main", "fixture/retry-policy.mjs"), original);
  assert.match(github.fileAt("night-shift/staging", "fixture/retry-policy.mjs"), /Object\.assign\(\{\}, defaultPolicy, overrides\)/);
  assert.ok(github.requests.every(request => !(request.path.endsWith("/merges") && request.body.base === "main")));
  const merge = github.requests.find(request => request.path.endsWith("/merges"));
  assert.match(gate.head, /^[0-9a-f]{40}$/);
  assert.deepEqual([merge.body.head, gate.mergedHead], [gate.head, gate.head]);
  assert.ok(github.requests.some(request => request.method === "GET" && request.path.endsWith("/pulls/1")));
  assert.ok(github.requests.some(request => request.path.endsWith("/compare/main..." + gate.head)));
  const gitHubCalls = github.requests.filter(request => request.path.startsWith("/repos/"));
  assert.ok(gitHubCalls.every(request => request.authorization === "Bearer test-token"));
  assert.ok(github.requests.filter(request => request.path.startsWith("/api/")).every(request => !request.authorization));
  assert.equal(doubles.tirionRuns(), 1);
});

test("a failed gate goes back to Tirion with SonarQube's findings, and only a passing commit merges", async context => {
  const { github, doubles } = await gated(context, { verdicts: ["failure", "success"] });
  await runCycle(doubles.cycleOptions("fixture"));
  const gate = doubles.read(1, "gate.json");
  assert.equal(gate.status, "merged");
  assert.deepEqual(gate.rounds.map(round => round.verdict.status), ["ERROR", "OK"]);
  const prompt = doubles.tirionPrompt(2);
  assert.match(prompt, /SonarQube quality gate/);
  assert.match(prompt, /fixture\/retry-policy\.mjs:4 javascript:S6661 Use an object spread/);
  assert.match(prompt, /Gate condition new_violations is 1/);
  assert.deepEqual(doubles.read(1, "tirion-attempts.json").map(item => item.trigger), ["triage", "sonarqube"]);
  assert.match(github.fileAt("night-shift/staging", "fixture/retry-policy.mjs"), /\{ \.\.\.defaultPolicy, \.\.\.overrides \}/);
  assert.equal(github.pulls.length, 1);
});

test("a gate that keeps failing holds the fix out of staging", async context => {
  const { github, doubles } = await gated(context, { verdicts: ["failure", "failure"] });
  const handoff = await runCycle(doubles.cycleOptions("fixture"));
  assert.equal(doubles.read(1, "gate.json").status, "held");
  assert.equal(github.refs.has("night-shift/staging"), false);
  assert.match(handoff.note, /stays out of night-shift\/staging/);
});

test("a slow gate is pending, a closed pull request stays closed, and a moved base is refused", async context => {
  const slow = await gated(context, { verdicts: ["pending"], env: { FLAKE_WATCH_GATE_WAIT_MINUTES: "0" } });
  await runCycle(slow.doubles.cycleOptions("fixture"));
  assert.equal(slow.doubles.read(1, "gate.json").status, "pending");

  slow.github.pulls[0].state = "closed";
  const again = await standIns(context);
  useGitHub(context, slow.github);
  await runCycle(again.cycleOptions("fixture"));
  const closed = again.read(1, "gate.json");
  assert.equal(closed.status, "closed");
  assert.equal(closed.pr.number, 1);
  assert.equal(slow.github.pulls.length, 1);

  const moved = { ...suiteFiles("fixture"), "fixture/retry-policy.mjs": original.replace("25", "30") };
  const stale = await gated(context, { verdicts: ["success"], files: moved });
  await runCycle(stale.doubles.cycleOptions("fixture"));
  assert.equal(stale.doubles.read(1, "gate.json").status, "stale-base");
  assert.equal(stale.github.pulls.length, 0);
});

test("only SonarQube Cloud's check for this project, this pull request and this commit counts", () => {
  const settings = { sonarApi: "https://sonarcloud.io", project: "night_flake", checkName: "SonarCloud Code Analysis" };
  const sha = "a".repeat(40);
  const check = (fields = {}) => ({
    id: 5, name: "SonarCloud Code Analysis", app: { slug: "sonarqubecloud" }, status: "completed", conclusion: "success", head_sha: sha,
    details_url: "https://sonarcloud.io/dashboard?id=night_flake&pullRequest=3", output: { title: "Quality Gate passed" }, ...fields
  });
  const verdict = (checks, pull = 3) => sonarVerdict(checks, settings, pull, sha);
  assert.deepEqual(verdict([check()]), {
    checkId: 5, pullRequest: 3, sha, title: "Quality Gate passed", url: "https://sonarcloud.io/dashboard?id=night_flake&pullRequest=3", status: "OK"
  });
  assert.equal(verdict([check({ app: { slug: "impostor" } })]).status, "pending");
  assert.equal(verdict([check({ details_url: "https://sonarcloud.io/dashboard?id=other&pullRequest=3" })]).status, "pending");
  assert.equal(verdict([check({ details_url: "https://evil.example/dashboard?id=night_flake&pullRequest=3" })]).status, "pending");
  assert.equal(verdict([check()], 4).status, "pending");
  assert.equal(verdict([check({ status: "in_progress", conclusion: null })]).status, "pending");
  assert.equal(verdict([check({ conclusion: "failure", output: { title: "Quality Gate failed" } })]).status, "ERROR");
  assert.equal(verdict([check({ output: { title: "Something else" } })]).status, "unknown");

  const branch = check({ id: 9, details_url: "https://sonarcloud.io/dashboard?id=night_flake&branch=flake-watch%2Ffixture-abc" });
  assert.deepEqual(verdict([branch]), {
    status: "pending", reason: "SonarQube has analyzed this commit, but not yet as pull request #3. A branch analysis does not count."
  });
  assert.equal(verdict([check({ details_url: "https://sonarcloud.io/dashboard?id=night_flake" })]).status, "pending");
  assert.equal(verdict([check({ details_url: "not a link" })]).status, "pending");
  assert.deepEqual(verdict([check({ head_sha: "b".repeat(40) })]), { status: "pending", reason: "No SonarQube check on this commit yet." });
  assert.equal(verdict([branch, check({ conclusion: "failure", output: { title: "Quality Gate failed" } })]).status, "ERROR");
});

const fixBranch = github => [...github.refs.keys()].find(name => name.startsWith("flake-watch/"));

test("a branch analysis never stands in for the pull request's gate", async context => {
  const { github, doubles } = await gated(context, { verdicts: ["success"], analyses: ["branch"], env: { FLAKE_WATCH_GATE_WAIT_MINUTES: "0" } });
  const handoff = await runCycle(doubles.cycleOptions("fixture"));
  const gate = doubles.read(1, "gate.json");
  assert.equal(gate.status, "pending");
  assert.match(gate.reason, /^SonarQube had not reported on pull request #1 within 0 minutes\. SonarQube has analyzed this commit, but not yet as pull request #1\. A branch analysis does not count\./);
  assert.equal(github.refs.has("night-shift/staging"), false);
  assert.match(handoff.note, /SonarQube has not reported on pull request #1 yet/);
});

test("a push to the fix branch after the gate passed keeps the fix out of staging", async context => {
  let github;
  let late;
  const setup = await gated(context, {
    verdicts: ["success"], onCheck: (sha, calls) => {
      if (calls === 2 && !late) late = github.push(fixBranch(github), { "fixture/retry-policy.mjs": "export const retryPolicy = () => ({});\n" });
    }
  });
  github = setup.github;
  const handoff = await runCycle(setup.doubles.cycleOptions("fixture"));
  const gate = setup.doubles.read(1, "gate.json");
  assert.equal(gate.status, "held");
  assert.equal(gate.reason, "Someone pushed to " + gate.branch + " after Flake Watch verified it. SonarQube passed " + gate.head.slice(0, 12) +
    ", but pull request #1 now points at " + late.slice(0, 12) + ". A person needs to look. The fix stays out of night-shift/staging.");
  assert.equal(github.refs.has("night-shift/staging"), false);
  assert.ok(github.requests.every(request => !request.path.endsWith("/merges")));
  assert.match(handoff.note, /stays out of night-shift\/staging\. Someone pushed to/);
});

test("the staging merge takes the verified commit, even if the branch moves at the last moment", async context => {
  let github;
  const setup = await gated(context, {
    verdicts: ["success"], beforeRequest: (method, path) => {
      if (method === "POST" && path.endsWith("/merges")) github.push(fixBranch(github), { "fixture/retry-policy.mjs": "export const unverified = true;\n" });
    }
  });
  github = setup.github;
  await runCycle(setup.doubles.cycleOptions("fixture"));
  const gate = setup.doubles.read(1, "gate.json");
  assert.equal(gate.status, "merged");
  assert.notEqual(github.refs.get(gate.branch), gate.head);
  const staged = github.fileAt("night-shift/staging", "fixture/retry-policy.mjs");
  assert.match(staged, /Object\.assign\(\{\}, defaultPolicy, overrides\)/);
  assert.doesNotMatch(staged, /unverified/);
});

test("a pull request that was closed or retargeted during the gate is held", async context => {
  const changes = [
    [pull => { pull.state = "closed"; }, /^Pull request #1 is closed, so its gate no longer applies\. The fix stays out/],
    [pull => { pull.base.ref = "release"; }, /^Pull request #1 no longer runs from flake-watch\/fixture-[0-9a-f]+ into main\./]
  ];
  for (const [change, reason] of changes) {
    let github;
    const setup = await gated(context, { verdicts: ["success"], onCheck: (sha, calls) => calls === 2 && change(github.pulls[0]) });
    github = setup.github;
    await runCycle(setup.doubles.cycleOptions("fixture"));
    const gate = setup.doubles.read(1, "gate.json");
    assert.equal(gate.status, "held");
    assert.match(gate.reason, reason);
    assert.equal(github.refs.has("night-shift/staging"), false);
  }
});

test("the pull request must come from the night repository, however GitHub spells its name", async context => {
  for (const [fullName, status] of [["Night/Flake", "merged"], ["fork/flake", "held"]]) {
    const { doubles } = await gated(context, { verdicts: ["success"], fullName });
    await runCycle(doubles.cycleOptions("fixture"));
    assert.equal(doubles.read(1, "gate.json").status, status);
  }
});

test("a fix branch that changes more than the verified files is held", async context => {
  const first = await gated(context, { verdicts: ["pending"], env: { FLAKE_WATCH_GATE_WAIT_MINUTES: "0" } });
  await runCycle(first.doubles.cycleOptions("fixture"));
  assert.equal(first.doubles.read(1, "gate.json").status, "pending");
  first.github.push(fixBranch(first.github), { "fixture/extra.mjs": "export const extra = 1;\n" });

  const again = await standIns(context);
  useGitHub(context, first.github);
  await runCycle(again.cycleOptions("fixture"));
  const gate = again.read(1, "gate.json");
  assert.equal(gate.status, "held");
  assert.match(gate.reason, /^Pull request #1 changes fixture\/extra\.mjs, fixture\/retry-policy\.mjs, not only the verified fixture\/retry-policy\.mjs\./);
  assert.equal(first.github.refs.has("night-shift/staging"), false);
});

test("settings explain what is missing and branch names are stable", () => {
  assert.match(gateSettings({}).reason, /Pull requests are off/);
  assert.match(gateSettings({ FLAKE_WATCH_GITHUB_REPO: "bad", FLAKE_WATCH_GITHUB_TOKEN: "t" }).reason, /owner\/name/);
  assert.match(gateSettings({ FLAKE_WATCH_GITHUB_REPO: "a/b" }).reason, /FLAKE_WATCH_GITHUB_TOKEN/);
  assert.match(gateSettings({ FLAKE_WATCH_GITHUB_REPO: "a/b", FLAKE_WATCH_GITHUB_TOKEN: "t" }).reason, /SONAR_PROJECT_KEY/);
  const env = { FLAKE_WATCH_GITHUB_REPO: "a/b", FLAKE_WATCH_GITHUB_TOKEN: "t", SONAR_PROJECT_KEY: "k" };
  assert.match(gateSettings({ ...env, FLAKE_WATCH_STAGING_BRANCH: "main" }).reason, /must differ/);
  assert.equal(gateSettings(env).ready, true);
  assert.equal(gateSettings({ ...env, FLAKE_WATCH_MERGE: "off" }).merge, false);
  assert.equal(branchName("examples/Day JS", "abc123abc123"), "flake-watch/examples-day-js-abc123abc123");
});

test("a configuration override cannot redirect staging to main or another branch", async context => {
  const env = { FLAKE_WATCH_PR_BASE: "develop", FLAKE_WATCH_STAGING_BRANCH: "main" };
  const { github, doubles } = await gated(context, { env });
  github.refs.set("develop", github.refs.get("main"));
  await runCycle(doubles.cycleOptions("fixture"));
  assert.equal(doubles.read(1, "gate.json").status, "unconfigured");
  assert.ok(github.requests.every(request => request.method === "GET"));
  const valid = { FLAKE_WATCH_GITHUB_REPO: "a/b", FLAKE_WATCH_GITHUB_TOKEN: "t", SONAR_PROJECT_KEY: "k" };
  assert.equal(gateSettings({ ...valid, FLAKE_WATCH_PR_BASE: "develop" }).ready, false);
  assert.equal(gateSettings({ ...valid, FLAKE_WATCH_STAGING_BRANCH: "release" }).ready, false);
  assert.equal(gateSettings({ ...valid, FLAKE_WATCH_MERGE: "false" }).ready, false);
});

test("a local change after verification is held before any push", async context => {
  let changed = false;
  const { github, doubles } = await gated(context, {
    beforeRequest(method, path) {
      if (changed || !path.endsWith("/git/ref/heads/main")) return;
      const fix = doubles.read(1, "fix.json");
      changed = doubles.read(1, "verification.json").status === "verified";
      appendFileSync(join(options.directory, fix.workspace, fix.files[0]), "// changed after testing\n");
    }
  });
  const options = doubles.cycleOptions("fixture");
  await runCycle(options);
  assert.ok(changed);
  assert.equal(doubles.read(1, "gate.json").status, "held");
  assert.ok(github.requests.every(request => request.method === "GET"));
});

test("a base change during either Sonar check prevents staging", async context => {
  for (const verdicts of [["success"], ["failure", "success"]]) {
    let checked = 0;
    const { github, doubles } = await gated(context, {
      verdicts, onCheck(sha, calls) {
        if (calls === 2 && ++checked === verdicts.length) {
          github.push("main", { "fixture/retry-policy.mjs": original.replace("25", "30") });
        }
      }
    });
    await runCycle(doubles.cycleOptions("fixture"));
    const gate = doubles.read(1, "gate.json");
    assert.equal(gate.status, "stale-base");
    assert.notEqual(gate.baseSha, github.refs.get("main"));
    assert.equal(github.refs.has("night-shift/staging"), false);
    assert.ok(github.requests.every(request => !request.path.endsWith("/merges")));
  }
});

test("the gate rechecks main after preparing staging and before sending a merge", async context => {
  const { github, doubles } = await gated(context, {
    beforeRequest(method, path, body) {
      if (body?.ref === "refs/heads/night-shift/staging") github.push("main", { "readme.md": "Update" });
    }
  });
  await runCycle(doubles.cycleOptions("fixture"));
  assert.equal(doubles.read(1, "gate.json").status, "stale-base");
  assert.ok(github.requests.every(request => !request.path.endsWith("/merges")));
});

test("merge off checks the PR but leaves staging untouched", async context => {
  const { github, doubles } = await gated(context, { env: { FLAKE_WATCH_MERGE: "off" } });
  await runCycle(doubles.cycleOptions("fixture"));
  const gate = doubles.read(1, "gate.json");
  assert.equal(gate.status, "passed");
  assert.equal(gate.check.sha, gate.head);
  assert.equal(github.refs.has("night-shift/staging"), false);
});

test("a blocked Sonar API falls back to annotations on the failed check only", async context => {
  const github = await startGitHub({ repository: "night/flake", project: "night_flake", files: {} });
  context.after(() => github.close());
  const settings = { sonarApi: github.url, project: "unavailable" };
  const verdict = { pullRequest: 9, checkId: 345, status: "ERROR" };
  const seen = [];
  const client = { async checkAnnotations(id) {
    seen.push(id);
    return [{ path: "fixture/retry-policy.mjs", start_line: 4, title: "Copy the policy" }, {}];
  } };
  const result = await repairFindings(client, settings, verdict);
  assert.deepEqual(seen, [345]);
  assert.deepEqual(result.issues, [{ path: "fixture/retry-policy.mjs", line: 4, rule: "SonarQube", message: "Copy the policy" }]);
  assert.equal(verdict.status, "ERROR");
  const denied = { async checkAnnotations() { throw new Error("Unavailable"); } };
  assert.deepEqual((await repairFindings(denied, settings, verdict)).issues, []);
});

const privateIdentity = { FLAKE_WATCH_GIT_NAME: "Example Dev", FLAKE_WATCH_GIT_EMAIL: "123+dev@users.noreply.github.com" };
const stage = "night-shift/staging";
const policy = "fixture/retry-policy.mjs";

test("incomplete identity settings and personal email addresses disable publication", () => {
  const config = { FLAKE_WATCH_GITHUB_REPO: "night/flake", FLAKE_WATCH_GITHUB_TOKEN: "test", SONAR_PROJECT_KEY: "night_flake" };
  for (const invalid of [{ FLAKE_WATCH_GIT_NAME: "" }, { FLAKE_WATCH_GIT_EMAIL: "" },
    { FLAKE_WATCH_GIT_EMAIL: "dev@example.org" }, { FLAKE_WATCH_GIT_NAME: "Dev\nExtra" }]) {
    assert.equal(gateSettings({ ...config, ...privateIdentity, ...invalid }).ready, false);
  }
});

test("private commits keep both identities through repair and staging, preserving other staged files", async context => {
  const { github, doubles } = await gated(context, { verdicts: ["failure", "success"], env: privateIdentity });
  const base = github.refs.get("main");
  github.refs.set(stage, base);
  const previous = github.push(stage, { "notes.md": "keep" });
  await runCycle(doubles.cycleOptions("fixture"));
  const gate = doubles.read(1, "gate.json");
  assert.equal(gate.status, "merged");
  const commits = github.requests.filter(r => r.method === "POST" && r.path.endsWith("/git/commits"));
  assert.equal(commits.length, 3);
  for (const { body } of commits) {
    assert.deepEqual(body.author, { name: privateIdentity.FLAKE_WATCH_GIT_NAME, email: privateIdentity.FLAKE_WATCH_GIT_EMAIL });
    assert.deepEqual(body.committer, body.author);
  }
  assert.deepEqual(commits.at(-1).body.parents, [previous, gate.head]);
  assert.equal(github.requests.some(r => r.path.endsWith("/merges")), false);
  assert.equal(github.requests.filter(r => r.method === "PATCH").every(r => r.body.force === false), true);
  assert.equal(github.refs.get("main"), base);
  assert.equal(github.refs.get(stage), gate.mergeSha);
  assert.equal(github.fileAt(stage, "notes.md"), "keep");
  assert.equal(github.fileAt(stage, policy), github.fileAt(gate.branch, policy));
});

test("private staging refuses conflicting file contents", async context => {
  const { github, doubles } = await gated(context, { env: privateIdentity });
  github.refs.set(stage, github.refs.get("main"));
  const prior = github.push(stage, { [policy]: "another fix" });
  await runCycle(doubles.cycleOptions("fixture"));
  assert.equal(doubles.read(1, "gate.json").status, "held");
  assert.equal(github.refs.get(stage), prior);
});

test("private staging stops if the destination advances while creating the merge commit", async context => {
  const { github, doubles } = await gated(context, {
    env: privateIdentity, beforeRequest(method, path, body) {
      if (method === "POST" && body?.parents?.length === 2) github.push(stage, { "notes.md": "late change" });
    }
  });
  await runCycle(doubles.cycleOptions("fixture"));
  assert.equal(doubles.read(1, "gate.json").status, "held");
  assert.equal(github.fileAt(stage, "notes.md"), "late change");
  assert.equal(github.fileAt(stage, policy), original);
});

test("revisiting a gated fix neither duplicates its staging commit nor reapplies a revert", async context => {
  const { github, doubles } = await gated(context, { env: privateIdentity });
  await runCycle(doubles.cycleOptions("fixture"));
  const first = doubles.read(1, "gate.json");
  assert.equal(first.status, "merged");
  const revisit = async () => {
    const next = await standIns(context);
    useGitHub(context, github, privateIdentity);
    await runCycle(next.cycleOptions("fixture"));
    return next.read(1, "gate.json");
  };
  const repeated = await revisit();
  assert.equal(repeated.status, "merged");
  assert.equal(repeated.mergeSha, first.mergeSha);
  const reverted = github.push(stage, { [policy]: original });
  assert.equal((await revisit()).status, "held");
  assert.equal(github.refs.get(stage), reverted);
});
