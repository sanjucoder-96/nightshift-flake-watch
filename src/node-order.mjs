// One child per order. Keep test stdout separate from the structured results on fd 3.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { run } from "node:test";
import { inspect } from "node:util";

const names = process.argv.slice(2);
const records = new Map(names.map(name => [resolve(name), { name, passed: true, tests: 0 }]));
const observed = new Set();

function recordFailure(row, data) {
  if (!row.passed) return;
  const error = data.details.error?.cause ?? data.details.error;
  row.passed = false;
  row.test = data.name;
  row.expected = error && "expected" in Object(error) ? inspect(error.expected) : "Test passes";
  row.actual = error && "actual" in Object(error) ? inspect(error.actual) : String(error?.message ?? error);
}

for await (const { type, data } of run({ files: [...records.keys()], isolation: "none", concurrency: 1 })) {
  if (type !== "test:pass" && type !== "test:fail") continue;
  if (data.skip || data.todo) continue;
  const row = records.get(data.file);
  if (!row) throw new Error("Cannot attribute a test result to the selected files");
  observed.add(row.name);
  if (data.details.type === "test") row.tests++;
  if (type === "test:fail") recordFailure(row, data);
}
const rows = [...records.values()];
if (rows.some((row, i) => !row.tests || row.name !== [...observed][i])) {
  throw new Error("Expected runnable node:test cases in the requested file order");
}
writeFileSync(3, JSON.stringify(rows));
