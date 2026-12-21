// Test setup shared by the workflow, gate and drill tests. Everything here is a stand-in:
// a scripted chat model for the Omega agents and a scripted Tirion. Nothing it produces is evidence.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startModel } from "./model.mjs";

export const root = fileURLToPath(new URL("..", import.meta.url));
export const tirionDouble = join(root, "test-support", "tirion.mjs");

export function setEnv(context, values) {
  const saved = {};
  for (const [key, value] of Object.entries(values)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  context.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

export const assignFix = {
  path: "retry-policy.mjs", search: "Object.assign(defaultPolicy, overrides)", replace: "Object.assign({}, defaultPolicy, overrides)"
};

// A run directory inside the project, so native suites copied there still resolve node_modules.
export async function standIns(context, { attempts = [{ edits: [assignFix] }], answers, env = {} } = {}) {
  mkdirSync(join(root, "runs"), { recursive: true });
  const run = mkdtempSync(join(root, "runs", ".test-"));
  context.after(() => rmSync(run, { recursive: true, force: true }));
  const model = await startModel(answers ?? ((body, n) => n % 2 ? "Triage: shared state leaks between tests." : "Handoff draft."));
  context.after(() => model.close());
  const scenario = join(run, "scenario.json");
  writeFileSync(scenario, JSON.stringify({ attempts }));
  setEnv(context, {
    NIGHTSHIFT_MODEL_URL: model.url, TIRION_BIN: tirionDouble, FAKE_TIRION_SCENARIO: scenario,
    FLAKE_WATCH_GIT_NAME: undefined, FLAKE_WATCH_GIT_EMAIL: undefined,
    FLAKE_WATCH_TIRION_ENV: "FAKE_TIRION_SCENARIO", FLAKE_WATCH_GITHUB_REPO: undefined, FLAKE_WATCH_GITHUB_TOKEN: undefined,
    SONAR_PROJECT_KEY: undefined, FLAKE_WATCH_TIRION_RETRIES: undefined, FLAKE_WATCH_REPO_ROOT: undefined, ...env
  });
  let cycles = 0;
  const cycleOptions = (fixture, suite = "fixture") => {
    const directory = join(run, "cycle-" + ++cycles);
    mkdirSync(directory);
    return { fixture: join(root, fixture), suite, directory, logFile: join(run, "events.jsonl"), offset: 0, runId: "test", cycle: cycles, runDirectory: run };
  };
  return {
    run, model, scenario, cycleOptions,
    tirionRuns: () => Number(readFileSync(scenario + ".count", "utf8")),
    tirionCall: n => JSON.parse(readFileSync(scenario + ".args-" + n + ".json", "utf8")),
    tirionPrompt: n => readFileSync(scenario + ".prompt-" + n + ".md", "utf8"),
    events: () => readFileSync(join(run, "events.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line)),
    read: (cycle, name) => JSON.parse(readFileSync(join(run, "cycle-" + cycle, name), "utf8"))
  };
}

export function suiteFiles(fixture) {
  const files = {};
  for (const name of readdirSync(join(root, fixture))) files[fixture + "/" + name] = readFileSync(join(root, fixture, name), "utf8");
  return files;
}
