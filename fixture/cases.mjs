import assert from "node:assert/strict";
import { retryPolicy } from "./retry-policy.mjs";

const cases = {
  fastMode() {
    assert.deepEqual(retryPolicy({ delayMs: 0 }), { maxAttempts: 3, delayMs: 0 });
  },
  bulkMode() {
    assert.deepEqual(retryPolicy({ maxAttempts: 7 }), { maxAttempts: 7, delayMs: 25 });
  },
  productionDefaults() {
    assert.deepEqual(retryPolicy(), { maxAttempts: 3, delayMs: 25 });
  }
};

for (const name of process.argv.slice(2)) {
  if (!Object.hasOwn(cases, name)) throw new Error("Unknown case: " + name);
  try {
    cases[name]();
    console.log(JSON.stringify({ name, passed: true }));
  } catch (error) {
    if (error.code !== "ERR_ASSERTION") throw error;
    console.log(JSON.stringify({
      name,
      passed: false,
      expected: error.expected,
      actual: error.actual
    }));
  }
}
