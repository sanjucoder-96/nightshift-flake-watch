import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readJson, writeAtomic } from "./artifacts.mjs";

function readAsset(name) {
  return readFileSync(new URL(name, import.meta.url), "utf8");
}

function cycleData(directory, cycle) {
  const path = join(directory, "cycle-" + cycle);
  const scan = readJson(join(path, "scan.json"));
  const verification = readJson(join(path, "verification.json"));
  const { note } = readJson(join(path, "handoff.json"));
  const patch = verification.patch ? readFileSync(join(path, "candidate.patch"), "utf8") : null;
  return { scan, verification, note, patch };
}

export function writeReport(directory, id, state) {
  const events = readFileSync(join(directory, "events.jsonl"), "utf8")
    .trim().split("\n").map((line) => JSON.parse(line));
  const cycles = Array.from({ length: state.completed }, (_, index) => cycleData(directory, index + 1));
  const { startedAt, finishedAt } = state;
  const latest = cycles.at(-1);
  const lines = [
    "# Flake Watch morning report", "",
    "Shift " + id + " started " + new Date(startedAt).toISOString() + ".",
    finishedAt ? "Completed " + new Date(finishedAt).toISOString() + "." : "In progress.",
    "", "[Interactive report](report.html) · [Run log](events.jsonl)", "",
    "## Latest handoff", "", latest.note, ""
  ];
  if (latest.patch) lines.push("[Review the candidate patch](cycle-" + cycles.length + "/candidate.patch)", "");
  lines.push("| Scan | Orders | Confirmed | Intermittent | Repair |", "| --- | ---: | ---: | ---: | --- |");
  cycles.forEach(({ scan, verification }, index) => {
    const n = index + 1;
    lines.push(`| [${n}](cycle-${n}/scan.json) | ${scan.pairsChecked} | ${scan.witnesses.length} | ${scan.intermittent.length} | ${verification.status} |`);
  });
  writeAtomic(join(directory, "morning-report.md"), lines.join("\n") + "\n");
  const data = JSON.stringify({ id, startedAt, finishedAt, cycles, events }).replaceAll("<", "\\u003c");
  const html = readAsset("report.html").replace("/* STYLE */", () => readAsset("report.css"))
    .replace("/* CLIENT */", () => readAsset("report-client.js"))
    .replace("/* DATA */", () => data);
  writeAtomic(join(directory, "report.html"), html);
}
