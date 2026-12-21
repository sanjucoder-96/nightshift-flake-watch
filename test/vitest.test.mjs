import { test } from "node:test";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { collectTests, orderedRunner, readRun, selectPair } from "../src/vitest.mjs";
import { probeCases } from "../src/probe.mjs";

test("the project and test file must both stay inside their respective roots", () => {
  const workspace = process.env.FLAKE_WATCH_WORKSPACE;
  try {
    process.env.FLAKE_WATCH_WORKSPACE = process.cwd();
    assert.throws(() => collectTests("..", "package.json"), /in the trusted workspace/);
    assert.throws(() => collectTests(resolve("fixture"), "../package.json"), /in the Vitest project/);
  } finally {
    if (workspace === undefined) delete process.env.FLAKE_WATCH_WORKSPACE;
    else process.env.FLAKE_WATCH_WORKSPACE = workspace;
  }
});

test("Vitest selection requires two distinct matches and prefers an exact title", () => {
  const names = ["cart > add", "cart > add twice", "cart > empty [default]?"];
  assert.deepEqual(selectPair(names, ["cart > add", "[default]?"]), [names[0], names[2]]);
  assert.throws(() => selectPair(names, ["add", "empty"]), /found 2/);
  assert.throws(() => selectPair(names, ["missing", "empty"]), /found 0/);
  assert.throws(() => selectPair(names, ["empty", "[default]"]), /different tests/);
});

test("a seed is associated with the observed order, including on confirmation", () => {
  const calls = [];
  const seeds = new Map();
  const run = orderedRunner((names, seed) => {
    const shuffled = seed === 1 ? ["read", "change"] : ["change", "read"];
    const order = names.length === 1 ? names : shuffled;
    calls.push([order, seed]);
    return order.map(name => ({ name, passed: name !== "read" || order[0] !== "change" }));
  }, seeds);
  const scan = probeCases(["change", "read"], run, "Vitest");
  assert.deepEqual(scan.orders.map(row => row.status), ["confirmed", "passed"]);
  assert.deepEqual(calls.slice(4).map(([, seed]) => seed), [1, 2, 2, 1]);
  const stuck = orderedRunner(() => [{ name: "read" }, { name: "change" }], new Map());
  assert.throws(() => stuck(["change", "read"]), /12 seeds/);
});

test("a suite error, skipped case or overlapping run cannot count as a Vitest witness", () => {
  const file = "cart.spec.ts";
  const names = ["change", "read"];
  const tests = names.map((name, start) => ({ name, start, passed: start === 0 }));
  function parse(rows, complete = true) {
    const stdout = "FLAKE_WATCH_RESULT " + JSON.stringify({ file, complete, tests: rows });
    return readRun({ stdout, status: 1 }, file, names);
  }
  assert.deepEqual(parse(tests), tests);
  assert.throws(() => parse(tests, false), /suite or process/);
  assert.throws(() => parse(tests.slice(1)), /exactly/);
  assert.throws(() => parse(tests.toReversed()), /sequential/);
  for (const flag of ["concurrent", "repeated"]) {
    assert.throws(() => parse([{ ...tests[0], [flag]: true }, tests[1]]), /sequential/);
  }
});
