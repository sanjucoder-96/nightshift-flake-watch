import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

function readCases(directory) {
  const cases = JSON.parse(readFileSync(join(directory, "test-cases.json"), "utf8"));
  if (!Array.isArray(cases) || cases.length < 2 || cases.length > 30 ||
      cases.some((name) => typeof name !== "string" || !name.trim()) ||
      new Set(cases).size !== cases.length) {
    throw new Error("test-cases.json must list between 2 and 30 distinct test names");
  }
  return cases;
}

function executeOrder(directory, order) {
  const stdout = execFileSync(process.execPath, ["cases.mjs", ...order], {
    cwd: directory,
    encoding: "utf8",
    timeout: 10_000,
    env: { PATH: process.env.PATH, TZ: "UTC" }
  });
  const results = stdout.trim().split("\n").map((line) => JSON.parse(line));
  if (results.length !== order.length || results.some((row, index) =>
    row.name !== order[index] || typeof row.passed !== "boolean"
  )) {
    throw new Error("Test process did not return a result for every requested case");
  }
  return results;
}

function checkPair(directory, order, stable) {
  const [first, second] = executeOrder(directory, order);
  if (!order.every((name) => stable.has(name))) return "blocked";
  if (first.passed && second.passed) return "passed";
  if (!first.passed) return "intermittent";

  const [control, repeat] = executeOrder(directory, order);
  if (!control.passed || !isDeepStrictEqual(repeat, second)) return "intermittent";
  return {
    predecessor: order[0],
    victim: order[1],
    expected: second.expected,
    observed: second.actual,
    reproductions: 2
  };
}

export function probe(directory, offset = 0) {
  const cases = readCases(directory);
  const stable = new Set();
  const persistentFailures = [];
  const intermittent = [];
  for (const name of cases) {
    const [first] = executeOrder(directory, [name]);
    const [second] = executeOrder(directory, [name]);
    if (first.passed && second.passed) stable.add(name);
    else if (!first.passed && isDeepStrictEqual(first, second)) persistentFailures.push(name);
    else intermittent.push([name]);
  }

  const pairs = cases.flatMap((first) =>
    cases.filter((second) => second !== first).map((second) => [first, second])
  );
  const witnesses = [];
  const orders = [];
  for (let index = 0; index < pairs.length; index++) {
    const order = pairs[(offset + index) % pairs.length];
    const result = checkPair(directory, order, stable);
    const status = typeof result === "string" ? result : "confirmed";
    if (status === "intermittent") intermittent.push(order);
    if (status === "confirmed") witnesses.push(result);
    orders.push({ order, status });
  }
  return {
    cases, isolated: cases.length, persistentFailures, intermittent,
    pairsChecked: pairs.length, witnesses, orders
  };
}
