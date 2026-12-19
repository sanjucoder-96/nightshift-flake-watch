import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { advanceShift, scheduledSuite, selectSuites } from "../src/rotation.mjs";

test("the same rotation resumes at the correct suite, then advances the test order", () => {
  const fixtures = selectSuites(["fixture", "examples/dayjs"], null);
  const state = { fixtures, completed: 0, interval: 100, deadline: 200 };
  assert.equal(scheduledSuite(fixtures, 0).suite, "fixture");
  advanceShift(state, 50);
  assert.equal(state.nextAt, 50);
  assert.deepEqual(selectSuites(undefined, state), fixtures);
  assert.equal(scheduledSuite(fixtures, state.completed).suite, "dayjs");
  advanceShift(state, 60);
  assert.equal(state.nextAt, 160);
  assert.equal(scheduledSuite(fixtures, state.completed).offset, 1);
  advanceShift(state, 220);
  assert.equal(state.finishedAt, undefined);
  advanceShift(state, 230);
  assert.equal(state.finishedAt, 230);
  assert.throws(() => selectSuites([...fixtures].reverse(), state), /another suite list/);
  assert.throws(() => selectSuites(["a/one","b/one"]), /distinct/);
  assert.deepEqual(selectSuites(undefined, { fixture: resolve("fixture") }), [fixtures[0]]);
});
