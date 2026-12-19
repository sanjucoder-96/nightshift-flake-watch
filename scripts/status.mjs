import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { readJson } from "../src/artifacts.mjs";
import { audit } from "../src/audit.mjs";
import { progress, suiteTotals } from "../src/progress.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { verify: { type: "boolean" }, watch: { type: "boolean" } }
});
const [id] = positionals;
if (!id || !/^[\w-]+$/.test(id)) throw new Error("Supply a run ID");
if (values.verify && values.watch) throw new Error("Run verify after monitoring finishes");
const path = join("runs", id);

function snapshot() {
  const log = readFileSync(join(path, "events.jsonl"), "utf8");
  // A concurrent append may still be writing the last line. Verification always reads every byte.
  const data = values.watch ? log.slice(0, log.lastIndexOf("\n") + 1) : log;
  if (!data.trim() && values.watch) {
    console.log("Waiting for the first event");
    return true;
  }
  const rows = data.trim().split("\n").map(line => JSON.parse(line));
  const status = progress(rows, readJson(join(path, "shift.json")));
  const totals = suiteTotals(rows);
  if (values.watch && process.stdout.isTTY) console.clear();
  const fields = Object.entries(status).filter(([, value]) => value !== undefined);
  console.table({ run: id, ...Object.fromEntries(fields) });
  if (totals.length) {
    console.log("Completed cycles · repeated observations included");
    console.table(totals);
  }
  if (values.verify) console.log("Continuity checks passed", audit(rows));
  return rows[0].event === "shift-started" && !["shift-finished", "shift-error"].includes(status.lastEvent);
}

while (snapshot() && values.watch) await delay(5000);
