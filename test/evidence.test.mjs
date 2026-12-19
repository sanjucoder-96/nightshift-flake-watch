import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { audit } from "../src/audit.mjs";

function events(id) {
  return readFileSync(join("runs", id, "events.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
}

test("the overnight evidence is continuous and separate from the crash drill", () => {
  const overnight = events("release-shift");
  const drill = events("recovery-release");
  assert.equal(audit(overnight).cycles, 23);
  assert.equal(drill.filter(row => row.event === "scan-finished").length, 1);
  assert.deepEqual(drill.find(row => row.event === "workflow-resumed").next, ["repair"]);
  assert.throws(() => audit(drill));
});

test("the published report agrees with each measured scan, verdict and downloadable patch", () => {
  const id = "cross-suite";
  const root = join("runs", id);
  const html = readFileSync(join(root, "report.html"), "utf8");
  const payload = JSON.parse(html.split('id="payload" type="application/json">')[1].split("</script>")[0]);
  const rows = events(id);
  assert.deepEqual(payload.events, rows);
  const sequence = rows.filter(row => row.event === "cycle-started").map(row => row.suite);
  assert.deepEqual(sequence, ["semver", "fixture", "dayjs", "slugify"]);
  assert.equal(payload.cycles.length, sequence.length);
  for (const [index, cycle] of payload.cycles.entries()) {
    const path = join(root, "cycle-" + (index + 1));
    const read = name => JSON.parse(readFileSync(join(path, name + ".json"), "utf8"));
    const scan = read("scan");
    const result = read("verification");
    assert.deepEqual(cycle.scan, scan);
    assert.deepEqual(cycle.verification, result);
    assert.equal(scan.suite, sequence[index]);
    assert.equal(scan.witnesses.length, [2, 4, 1, 1][index]);
    assert.equal(result.gate.revision, rows[0].revision);
    assert.equal(result.gate.status, "OK");
    const patch = join(path, "candidate.patch");
    if (index < 2) {
      assert.equal(result.status, "verified");
      assert.equal(result.orders.filter(pair => pair.status === "passed").length, scan.pairsChecked);
      assert.equal(cycle.patch, readFileSync(patch, "utf8"));
    } else {
      assert.equal(result.status, "needs-review");
      assert.equal(cycle.patch, null);
      assert.equal(existsSync(patch), false);
    }
  }
});
