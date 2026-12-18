import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { handoffNote, runCycle } from "../src/workflow.mjs";

test("Omega runs both agents and verifies a reviewed patch against all test orders", async (context) => {
  const requests = [];
  const answers = [
    "The retry policy mutates shared defaults. Copy the defaults before applying overrides.",
    "The candidate passed all six test orders and is ready for human review."
  ];
  const server = createServer(async (request, response) => {
    let payload = "";
    for await (const chunk of request) payload += chunk;
    const body = JSON.parse(payload);
    const content = answers[requests.push(body) - 1];
    const metadata = { id: "test-reply", created: 1, model: body.model };
    if (body.stream) {
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      const chunk = (delta, reason = null) => response.write("data: " + JSON.stringify({
        ...metadata, object: "chat.completion.chunk",
        choices: [{ index: 0, delta, finish_reason: reason }]
      }) + "\n\n");
      chunk({ role: "assistant", content });
      chunk({}, "stop");
      response.end("data: [DONE]\n\n");
    } else {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({
        ...metadata, object: "chat.completion",
        choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }]
      }));
    }
  }).listen(0, "127.0.0.1");
  context.after(() => server.close());
  await once(server, "listening");
  const directory = mkdtempSync(join(process.cwd(), ".test-workflow-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const reviewer = join(directory, "tirion-test-double");
  writeFileSync(reviewer, "#!/bin/sh\nprintf '%s\\n' 'return Object.assign({}, defaultPolicy, overrides);'\n", { mode: 0o700 });
  const saved = { sonar: process.env.SONAR_PROJECT_KEY, model: process.env.NIGHTSHIFT_MODEL_URL, tirion: process.env.TIRION_BIN };
  delete process.env.SONAR_PROJECT_KEY;
  process.env.NIGHTSHIFT_MODEL_URL = "http://127.0.0.1:" + server.address().port + "/v1";
  process.env.TIRION_BIN = reviewer;
  context.after(() => {
    for (const [key, value] of Object.entries({
      SONAR_PROJECT_KEY: saved.sonar, NIGHTSHIFT_MODEL_URL: saved.model, TIRION_BIN: saved.tirion
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const fixture = fileURLToPath(new URL("../fixture", import.meta.url));
  const run = { fixture, directory, logFile: join(directory, "events.jsonl"), offset: 0 };
  assert.equal(await runCycle(run), answers[1]);
  assert.equal(await runCycle(run), answers[1]);
  assert.equal(requests.length, 2);
  const verification = JSON.parse(readFileSync(join(directory, "verification.json"), "utf8"));
  assert.equal(verification.status, "verified");
  assert.equal(verification.pairsChecked, 6);
  assert.deepEqual(verification.witnesses, []);
  assert.match(readFileSync(join(directory, "candidate.patch"), "utf8"), /Object.assign\(\{\}, defaultPolicy/);
});

test("a model cannot announce a patch for an unsupported or failed repair", context => {
  const directory = mkdtempSync(join(process.cwd(), ".test-note-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const draft = "Local patch needs human review.";
  const verification = join(directory, "verification.json");
  writeFileSync(verification, JSON.stringify({ status: "needs-review" }));
  writeFileSync(join(directory, "scan.json"), JSON.stringify({ witnesses: [{ predecessor: "A", victim: "B" }] }));
  assert.match(handoffNote(directory, draft), /B passed alone and failed twice after A.*No patch was created/);
  writeFileSync(verification, JSON.stringify({ status: "failed" }));
  assert.match(handoffNote(directory, draft), /Do not apply/);
});
