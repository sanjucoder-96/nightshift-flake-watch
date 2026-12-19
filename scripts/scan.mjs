import { parseArgs } from "node:util";
import { mkdirSync, realpathSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";
import { logEvent, writeAtomic } from "../src/artifacts.mjs";
import { diagnose } from "../src/diagnosis.mjs";
import { probe } from "../src/probe.mjs";
import { writeReport } from "../src/report.mjs";
import { selectSuites } from "../src/rotation.mjs";

const { values } = parseArgs({ options: { fixture: { type: "string", multiple: true } } });
const root = realpathSync(process.cwd());
const suites = selectSuites(values.fixture, null, resolve("fixture")).map(suite => realpathSync(suite));
if (suites.some(suite => !suite.startsWith(root + sep))) throw new Error("Select a suite inside the project directory");
const startedAt = Date.now();
const id = "scan-" + startedAt;
const directory = resolve("runs", id);
mkdirSync(directory, { recursive: true });
const log = join(directory, "events.jsonl");
logEvent(log, "local-scan-started");
for (const [index, suite] of suites.entries()) {
  const cycle = join(directory, "cycle-" + (index + 1));
  mkdirSync(cycle);
  const scan = probe(suite);
  scan.suite = basename(suite);
  scan.diagnosis = diagnose(suite, scan);
  const verification = {
    status: scan.witnesses.length ? "needs-review" : "no-candidate",
    reason: "Scan only. No model or repair tool ran."
  };
  const note = "Local scan only. Run a shift for agent triage and a repair review.";
  for (const [key, data] of Object.entries({ scan, verification, handoff: { note } })) {
    writeAtomic(join(cycle, key + ".json"), JSON.stringify(data));
  }
  logEvent(log, "scan-finished", { suite: scan.suite, pairsChecked: scan.pairsChecked, confirmed: scan.witnesses.length });
}
writeReport(directory, id, { startedAt, finishedAt: Date.now(), completed: suites.length, fixtures: suites });
console.log(join(directory, "report.html"));
