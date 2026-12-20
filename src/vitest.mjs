import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { probeCases } from "./probe.mjs";

const reporter = fileURLToPath(new URL("./vitest-reporter.mjs", import.meta.url));
const prefix = "FLAKE_WATCH_RESULT ";

function invoke(project, args) {
  const result = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", ...args], {
    cwd: project, encoding: "utf8", timeout: 30_000,
    env: { PATH: process.env.PATH, TZ: "UTC", CI: "true", NO_COLOR: "1" }
  });
  if (result.error) throw result.error;
  return result;
}

// Projects can log during collection, so read the manifest separately from stdout.
function listTests(project, file) {
  mkdirSync("runs", { recursive: true });
  const directory = mkdtempSync(resolve("runs", "vitest-list-"));
  const manifest = join(directory, "tests.json");
  try {
    const result = invoke(project, ["list", file, "--json=" + manifest]);
    if (result.status !== 0) throw new Error("Vitest collection failed. " + result.stderr);
    return JSON.parse(readFileSync(manifest, "utf8"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function collectTests(project, filename) {
  const file = realpathSync(resolve(project, filename));
  if (!file.startsWith(project + sep)) throw new Error("Select a file in the Vitest project");
  const local = relative(project, file);
  // Ask the same executable that runs the tests for its version.
  const info = invoke(project, ["--version"]);
  const version = /^vitest\/(4\.\d+\.\d+)\b/.exec(info.stdout)?.[1];
  if (info.status !== 0 || !version) throw new Error("Use a project with Vitest 4 installed");
  const tests = listTests(project, file);
  if (!tests.length || tests.some(test => test.file !== file)) {
    throw new Error("Select one Vitest file containing runnable tests");
  }
  return { file, local, project, version, names: tests.map(test => test.name) };
}

export function selectPair(names, selectors) {
  if (selectors.length !== 2) throw new Error("Choose two tests by unique name or substring");
  const pair = selectors.map(selector => {
    const exact = names.filter(name => name === selector);
    const matches = exact.length ? exact : names.filter(name => name.includes(selector));
    if (!selector.trim() || matches.length !== 1) {
      throw new Error("Expected one test matching " + JSON.stringify(selector) + ", found " + matches.length);
    }
    return matches[0];
  });
  if (pair[0] === pair[1]) throw new Error("Choose two different tests");
  return pair;
}

// Vitest 4 joins nested titles with spaces for filtering, and " > " for reporting.
function titlePattern(name) {
  return name.split(" > ").map(part => part.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(?: > | )");
}

export function readRun(result, file, names) {
  const lines = result.stdout.split("\n").filter(line => line.startsWith(prefix));
  if (lines.length !== 1) throw new Error("Missing Vitest results. " + result.stderr);
  const output = JSON.parse(lines[0].slice(prefix.length));
  const rows = output.tests;
  if (!output.complete || output.file !== file || result.status !== Number(rows.some(row => !row.passed))) {
    throw new Error("Vitest reported a suite or process error. " + result.stderr);
  }
  if (rows.length !== names.length || names.some(name => !rows.some(row => row.name === name))) {
    throw new Error("Vitest did not run exactly the selected tests. Check skipped tests and duplicate names.");
  }
  if (rows.some(row => row.concurrent || row.repeated || row.start < 0) ||
      (rows.length === 2 && rows[0].start >= rows[1].start)) {
    throw new Error("Select sequential tests without retries or repetitions");
  }
  return rows;
}

function runSeed(suite, names, seed) {
  const filter = "(?:^| )(?:" + names.map(titlePattern).join("|") + ")$";
  const result = invoke(suite.project, [
    "run", suite.file, "--sequence.shuffle.tests", "--sequence.seed", String(seed),
    "--testNamePattern", filter, "--reporter", reporter
  ]);
  return readRun(result, suite.file, names);
}

export function orderedRunner(run, seeds) {
  return names => {
    const key = JSON.stringify(names);
    const known = seeds.get(key);
    for (let seed = known ?? 1; seed <= 12; seed++) {
      const rows = run(names, seed);
      const observedOrder = JSON.stringify(rows.map(row => row.name));
      seeds.set(observedOrder, seed);
      if (observedOrder === key) {
        return rows.map(({ name, passed, expected, actual }) => ({ name, test: name, passed, expected, actual }));
      }
      if (known) throw new Error("The same seed produced a different test order");
    }
    throw new Error("Vitest could not produce both orders in 12 seeds. Choose two shuffleable tests.");
  };
}

export function probeVitest(suite, selectors) {
  const pair = selectPair(suite.names, selectors);
  const seeds = new Map();
  const run = orderedRunner((names, seed) => runSeed(suite, names, seed), seeds);
  const labels = selectors.some(name => name.length > 32) ? ["Test 1", "Test 2"] : selectors;
  const fullNames = new Map(labels.map((label, index) => [label, pair[index]]));
  const runLabels = order => {
    const results = run(order.map(label => fullNames.get(label)));
    return results.map((result, index) => ({ ...result, name: order[index] }));
  };
  const scan = probeCases(labels, runLabels, "Vitest " + suite.version);
  scan.titles = pair;
  scan.file = suite.local;
  for (const row of scan.orders) {
    row.seed = seeds.get(JSON.stringify(row.order.map(label => fullNames.get(label))));
  }
  return scan;
}
