import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readJson, writeAtomic } from "./artifacts.mjs";

function readAsset(name) {
  return readFileSync(new URL(name, import.meta.url), "utf8");
}

// Keep the raw agent draft in handoff.json. Render measured outcomes in both reports.
export function reportNote(verification, draft) {
  if (verification.status !== "verified") return draft;
  const advice = /\b(contract|shared|mutation|isolation|mutates?)\b/i.test(draft)
    ? "Check that callers do not rely on mutating the original object."
    : "Add the failing order to your regression tests before applying the patch.";
  return "The patch was tested on a disposable copy. The source is unchanged. " + advice;
}

function cycleData(directory, cycle) {
  const path = join(directory, "cycle-" + cycle);
  const scan = readJson(join(path, "scan.json"));
  const verification = readJson(join(path, "verification.json"));
  const { note: draft } = readJson(join(path, "handoff.json"));
  const note = reportNote(verification, draft);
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
  const example = latest.scan.witnesses[0];
  if (example) lines.push("Reproduced twice · `" + example.predecessor + "` → `" + example.victim + "`", "");
  const { gate, reason, status, pairsChecked } = latest.verification;
  if (reason) lines.push(reason, "");
  if (status === "verified") lines.push("All " + pairsChecked + " ordered pairs passed on the patched copy.", "");
  if (gate?.project) lines.push("SonarQube · " + (gate.revision ?? "default branch") + " · " + gate.status, "");
  if (latest.patch && status === "verified" && (!gate?.project || gate.status === "OK")) lines.push("[Review the candidate patch](cycle-" + cycles.length + "/candidate.patch)", "");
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
