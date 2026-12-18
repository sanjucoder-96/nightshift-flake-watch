import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { audit } from "../src/audit.mjs";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { verify: { type: "boolean" } } });
const [id] = positionals;
if (!id || !/^[\w-]+$/.test(id)) throw new Error("Supply a run ID");
const file = join("runs", id, "events.jsonl");
const rows = readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line));
const last = rows.at(-1);
const count = event => rows.filter(row => row.event === event).length;
const result = rows.findLast(row => row.event === "repair-finished");
console.table({
  run: id, started: rows[0].timestamp, target: rows[0].deadline, lastEvent: last.event,
  updated: last.timestamp, scans: count("cycle-finished"), resumptions: count("shift-resumed"),
  errors: count("shift-error"), lastRepair: result?.status, gate: result?.mainQualityGate
});
if (values.verify) console.log("Continuity checks passed", audit(rows));
