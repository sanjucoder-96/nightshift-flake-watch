import { parseArgs } from "node:util";
import { mkdirSync, realpathSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { logEvent, writeAtomic } from "../src/artifacts.mjs";
import { probe } from "../src/probe.mjs";
import { writeReport } from "../src/report.mjs";

const { values } = parseArgs({ options: { fixture: { type: "string", default: "fixture" } } });
const root = realpathSync(process.cwd());
const suite = realpathSync(resolve(root, values.fixture));
if (!suite.startsWith(root + sep)) throw new Error("Select a suite inside the project directory");
const startedAt = Date.now();
const id = "scan-" + startedAt;
const directory = resolve("runs", id);
const cycle = join(directory, "cycle-1");
mkdirSync(cycle, { recursive: true });
const log = join(directory, "events.jsonl");
logEvent(log, "local-scan-started");
const scan = probe(suite);
const verification = {
  status: scan.witnesses.length ? "needs-review" : "no-candidate",
  reason: "Scan only. No model or repair tool ran."
};
const note = "Local scan only. Run a shift for agent triage and a repair review.";
for (const [key, data] of Object.entries({ scan, verification, handoff: { note } })) {
  writeAtomic(join(cycle, key + ".json"), JSON.stringify(data));
}
logEvent(log, "scan-finished", { pairsChecked: scan.pairsChecked, confirmed: scan.witnesses.length });
writeReport(directory, id, { startedAt, finishedAt: Date.now(), completed: 1 });
console.log(join(directory, "report.html"));
