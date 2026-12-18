import { test } from "node:test";
import assert from "node:assert/strict";
import { readQualityGate, revisionGate } from "../src/quality.mjs";

test("records the default branch gate with failed metrics", async () => {
  const gate = await readQualityGate("team_app", async (url) => {
    assert.equal(url.searchParams.get("projectKey"), "team_app");
    return Response.json({ projectStatus: { status: "ERROR", conditions: [
      { metricKey: "coverage", status: "ERROR", actualValue: "56" },
      { metricKey: "bugs", status: "OK", actualValue: "0" }
    ] } });
  });
  assert.deepEqual(gate.failures, [{ metricKey: "coverage", actualValue: "56" }]);
  assert.equal(gate.status, "ERROR");
});

test("distinguishes a missing project, denied access and service downtime", async () => {
  assert.equal((await readQualityGate("")).status, "unconfigured");
  const denied = await readQualityGate("team_app", async () => new Response("", { status: 403 }));
  assert.equal(denied.httpStatus, 403);
  const offline = await readQualityGate("team_app", async () => { throw new Error("offline"); });
  assert.equal(offline.status, "unavailable");
});

const revision = "a".repeat(40);
const sonarCheck = {
  app: { id: 12526, slug: "sonarqubecloud" }, head_sha: revision,
  details_url: "https://sonarcloud.io/dashboard?id=team_app&branch=main",
  name: "SonarCloud Code Analysis", id: 42, status: "completed",
  conclusion: "success", output: { title: "Quality Gate passed" }
};

async function checkResult(...checks) {
  return revisionGate("team_app", "team/app", revision, async url => {
    assert.equal(url, "https://api.github.com/repos/team/app/commits/" + revision + "/check-runs");
    return Response.json({ check_runs: checks });
  });
}

test("the exact revision needs a successful SonarQube gate from its official app", async () => {
  assert.equal((await checkResult(sonarCheck)).status, "OK");
  assert.equal((await checkResult({ ...sonarCheck, conclusion: "failure" })).status, "ERROR");
  assert.equal((await checkResult({ ...sonarCheck, status: "queued" })).status, "pending");
  for (const change of [{ app: { id: 1 } }, { head_sha: "b".repeat(40) }, { output: {} },
    { details_url: "https://sonarcloud.io/dashboard?id=other&branch=main" }]) {
    assert.equal((await checkResult({ ...sonarCheck, ...change })).status, "unavailable");
  }
  assert.equal((await checkResult(sonarCheck, sonarCheck)).status, "unavailable");
  assert.equal((await revisionGate("team_app", "team/app", "modified")).status, "unavailable");
});
