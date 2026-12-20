import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { logEvent, writeAtomic } from "../src/artifacts.mjs";
import { writeReport } from "../src/report.mjs";

export function runScan(suites) {
  const startedAt = Date.now();
  const id = "scan-" + startedAt;
  const directory = resolve("runs", id);
  mkdirSync(resolve("runs"), { recursive: true });
  mkdirSync(directory);
  const log = join(directory, "events.jsonl");
  logEvent(log, "local-scan-started");
  for (const [index, suite] of suites.entries()) {
    const cycle = join(directory, "cycle-" + (index + 1));
    mkdirSync(cycle);
    const scan = suite.probe();
    scan.suite = suite.name;
    const review = scan.witnesses.length || scan.persistentFailures.length || scan.intermittent.length;
    const verification = {
      status: review ? "needs-review" : "no-candidate",
      reason: "Scan only. No model or repair tool ran."
    };
    const note = scan.titles
      ? [scan.file, ...scan.titles.map((title, i) => scan.cases[i] + " — " + title)].join("\n")
      : "Local scan only. Run a shift for agent triage and a repair review.";
    for (const [key, data] of Object.entries({ scan, verification, handoff: { note } })) {
      writeAtomic(join(cycle, key + ".json"), JSON.stringify(data));
    }
    logEvent(log, "scan-finished", { suite: scan.suite, pairsChecked: scan.pairsChecked, confirmed: scan.witnesses.length });
  }
  writeReport(directory, id, { startedAt, finishedAt: Date.now(), completed: suites.length, fixtures: suites.map(suite => suite.path) });
  console.log(join(directory, "report.html"));
}
