import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const tests = new Map([
  ["probeFailure", "a probe failure degrades to serverStatus:null (unknown), never throws"],
  ["staleRecord", "a dead session with a stale record: heartbeatFresh:false + terminal status probe"]
]);
const filters = new Map([
  ["probeFailure", "a probe failure degrades to serverStatus"],
  ["staleRecord", "a dead session with a stale record"]
]);
const order = process.argv.slice(2);
if (order.length < 1 || order.length > 2 || new Set(order).size !== order.length ||
    order.some(name => !tests.has(name))) {
  throw new Error("Select one or both distinct Web Downloader tests");
}

// Vitest 4.1.9 with seed 2 puts the probe failure first. Seed 1 reverses it.
const seed = order[0] === "probeFailure" ? "2" : "1";
const reporter = fileURLToPath(new URL("./reporter.mjs", import.meta.url));
const result = spawnSync(process.execPath, [
  "node_modules/vitest/vitest.mjs", "run", "tests/unit/download-liveness-record.test.ts",
  "--sequence.shuffle.tests", "--sequence.seed", seed,
  "--testNamePattern", order.map(name => filters.get(name)).join("|"),
  "--reporter", reporter
], {
  cwd: fileURLToPath(new URL("./source/", import.meta.url)),
  encoding: "utf8",
  timeout: 8_000
});
if (result.error) throw result.error;

const prefix = "FLAKE_WATCH_CASE ";
const records = result.stdout.split("\n").filter(line => line.startsWith(prefix))
  .map(line => JSON.parse(line.slice(prefix.length)));
if (records.length !== order.length || records.some((row, index) => row.name !== tests.get(order[index])) ||
    result.status !== Number(records.some(row => !row.passed))) {
  throw new Error("Vitest did not finish the requested test order. " + result.stderr);
}

for (const [index, row] of records.entries()) {
  console.log(JSON.stringify({
    name: order[index],
    passed: row.passed,
    test: row.name,
    expected: row.expected,
    actual: row.actual ?? row.message
  }));
}
