import { test } from "node:test";
import assert from "node:assert/strict";
import { readQualityGate } from "../src/quality.mjs";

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
