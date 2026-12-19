import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";
import { morningCounts } from "./morning-counts.mjs";
import { readJson, writeAtomic } from "./artifacts.mjs";

function readAsset(name) {
  return readFileSync(new URL(name, import.meta.url), "utf8");
}

// Keep the raw agent draft in handoff.json. Render measured outcomes in both reports.
export function reportNote(verification, draft, site) {
  if (verification.status !== "verified") return draft;
  if (["sort", "reverse"].includes(site?.kind)) {
    return "The patch was tested on a disposable copy. Check whether callers depend on an in-place update or the original array identity.";
  }
  const advice = /\b(contract|shared|mutation|isolation|mutates?)\b/i.test(draft)
    ? "Check that callers do not rely on mutating the original object."
    : "Add the failing order to your regression tests before applying the patch.";
  return "The patch was tested on a disposable copy. The source is unchanged. " + advice;
}

function cycleData(directory, cycle, fixture) {
  const path = join(directory, "cycle-" + cycle);
  const scan = readJson(join(path, "scan.json"));
  const verification = readJson(join(path, "verification.json"));
  const { note: draft } = readJson(join(path, "handoff.json"));
  const note = reportNote(verification, draft, scan.diagnosis?.site);
  const local = fixture && relative(fileURLToPath(new URL("..", import.meta.url)), fixture);
  const replayPath = local && /^[\w-]+(?:\/[\w-]+)*$/.test(local) ? local : undefined;
  const patch = verification.patch ? readFileSync(join(path, "candidate.patch"), "utf8") : null;
  return { scan, verification, note, patch, replayPath };
}

export function writeReport(directory, id, state) {
  const events = readFileSync(join(directory, "events.jsonl"), "utf8")
    .trim().split("\n").map((line) => JSON.parse(line));
  const suitesInOrder = state.fixtures ?? [state.fixture];
  const cycles = Array.from({ length: state.completed }, (_, index) =>
    cycleData(directory, index + 1, suitesInOrder[index % suitesInOrder.length]));
  const { startedAt, finishedAt } = state;
  const latest = cycles.at(-1);
  const suites = new Set(cycles.map(cycle => cycle.scan.suite));
  const lines = [
    "# Flake Watch morning report", "",
    "Shift " + id + " started " + new Date(startedAt).toISOString() + ".",
    finishedAt ? "Completed " + new Date(finishedAt).toISOString() + "." : "In progress.",
    "", "[Interactive report](report.html) · [Run log](events.jsonl)", "",
    suites.size > 1 ? "## Latest handoff · " + latest.scan.suite : "## Latest handoff", "", latest.note, ""
  ];
  const example = latest.scan.witnesses[0];
  if (example) lines.push("Reproduced twice · `" + example.predecessor + "` → `" + example.victim + "`", "");
  const { gate, reason, status, pairsChecked } = latest.verification;
  if (reason && !latest.note.includes(reason)) lines.push(reason, "");
  if (status === "verified") lines.push("All " + pairsChecked + " ordered pairs passed on the patched copy.", "");
  if (gate?.project) lines.push("SonarQube · " + (gate.revision ?? "default branch") + " · " + gate.status, "");
  if (latest.patch && status === "verified" && (!gate?.project || gate.status === "OK")) lines.push("[Review the candidate patch](cycle-" + cycles.length + "/candidate.patch)", "");
  lines.push("| Scan | Suite | Orders | Confirmed | Intermittent | Decision |", "| --- | --- | ---: | ---: | ---: | --- |");
  cycles.forEach(({ scan, verification }, index) => {
    const n = index + 1;
    const name = (scan.suite ?? "Local").replaceAll("|", " ");
    lines.push(`| [${n}](cycle-${n}/scan.json) | ${name} | ${scan.pairsChecked} | ${scan.witnesses.length} | ${scan.intermittent.length} | [${verification.status}](cycle-${n}/verification.json) |`);
  });
  writeAtomic(join(directory, "morning-report.md"), lines.join("\n") + "\n");
  const html = renderReport({ id, startedAt, finishedAt, cycles, events });
  writeAtomic(join(directory, "report.html"), html);
}

// An optional recording belongs to this export only. Never reuse it on another shift.
export function renderReport(payload, recording) {
  const counts = morningCounts(payload.cycles);
  const data = JSON.stringify({ ...payload, counts, recording }).replaceAll("<", "\\u003c");
  return readAsset("report.html").replace("/* STYLE */", () => readAsset("report.css"))
    .replace("/* CLIENT */", () => readAsset("report-client.js"))
    .replace("/* DATA */", () => data);
}
