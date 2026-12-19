import assert from "node:assert/strict";
import { test } from "node:test";
import { probe } from "../src/probe.mjs";

test("the slugify control passes every order and omitting one cleanup breaks exactly one", () => {
  const control = probe("benchmarks/slugify/with-reset");
  const changed = probe("benchmarks/slugify/missing-reset");
  assert.deepEqual(changed.cases, control.cases);
  for (const result of [control, changed]) {
    assert.equal(result.isolated, 3);
    assert.equal(result.pairsChecked, 6);
    assert.deepEqual(result.intermittent, []);
    assert.deepEqual(result.persistentFailures, []);
  }
  assert.ok(control.orders.every(pair => pair.status === "passed"));
  assert.deepEqual(control.witnesses, []);
  assert.deepEqual(changed.witnesses, [{
    predecessor: "emptyMap", victim: "cyrillic", test: undefined,
    expected: "foo-u-bar-baz", observed: "foo-bar-baz", reproductions: 2
  }]);
  assert.equal(changed.orders.filter(pair => pair.status === "passed").length, 5);
});
