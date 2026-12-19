import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

const nodeRunner = fileURLToPath(new URL("./node-order.mjs", import.meta.url));

function readCases(directory, native) {
  const cases = native
    ? readdirSync(directory, { withFileTypes: true })
      .filter(file => file.isFile() && /\.test\.[cm]?js$/.test(file.name))
      .map(file => file.name).sort()
    : JSON.parse(readFileSync(join(directory, "test-cases.json"), "utf8"));
  if (!Array.isArray(cases) || cases.length < 2 || cases.length > 30 ||
      cases.some((name) => typeof name !== "string" || !name.trim()) ||
      new Set(cases).size !== cases.length) {
    throw new Error(native ? "Expected 2–30 *.test.js, *.test.cjs or *.test.mjs files"
      : "test-cases.json must list between 2 and 30 distinct test names");
  }
  return cases;
}

function executeOrder(directory, order) {
  const options = {
    cwd: directory,
    encoding: "utf8",
    timeout: 10_000,
    env: { PATH: process.env.PATH, TZ: "UTC" }
  };
  if (!existsSync(join(directory, "test-cases.json"))) {
    const child = spawnSync(process.execPath, [nodeRunner, ...order], {
      ...options, stdio: ["ignore", "ignore", "pipe", "pipe"]
    });
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error(child.stderr || "Node test runner failed");
    return JSON.parse(child.output[3]);
  }
  const stdout = execFileSync(process.execPath, ["cases.mjs", ...order], options);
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
    test: second.test,
    expected: second.expected,
    observed: second.actual,
    reproductions: 2
  };
}

export function probe(directory, offset = 0) {
  const native = !existsSync(join(directory, "test-cases.json"));
  const cases = readCases(directory, native);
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
    runner: native ? "node:test" : "adapter", cases, isolated: cases.length, persistentFailures, intermittent,
    pairsChecked: pairs.length, witnesses, orders
  };
}

// Recheck just one suspected dependency, with a reversed control, in fresh processes.
export function replay(directory, requestedFirst, requestedSecond) {
  const cases = readCases(directory, !existsSync(join(directory, "test-cases.json")));
  // Use CLI values only as lookup keys. Child arguments come from the trusted suite.
  const first = cases.find(name => name === requestedFirst);
  const second = cases.find(name => name === requestedSecond);
  if (!first || !second || first === second) {
    throw new Error("Choose two different cases from the selected suite");
  }
  const baseline = [first, second].map(name => {
    const attempts = [executeOrder(directory, [name])[0], executeOrder(directory, [name])[0]];
    return { name, passed: attempts.every(row => row.passed) };
  });
  const stable = new Set(baseline.filter(row => row.passed).map(row => row.name));
  const forward = checkPair(directory, [first, second], stable);
  const reverse = checkPair(directory, [second, first], stable);
  return { baseline, forward, reverse };
}
