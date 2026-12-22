import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";
import { morningCounts, patchReady } from "./morning-counts.mjs";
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
  const handoff = readJson(join(path, "handoff.json")) ?? {};
  const fix = readJson(join(path, "fix.json")) ?? undefined;
  const gate = readJson(join(path, "gate.json")) ?? undefined;
  const attempts = readJson(join(path, "tirion-attempts.json")) ?? undefined;
  // A v0.1 handoff holds only the agent's draft. From v0.2 the measured note comes first.
  const note = fix ? handoff.note : reportNote(verification, handoff.note, scan.diagnosis?.site);
  const local = fixture && relative(fileURLToPath(new URL("..", import.meta.url)), fixture);
  const replayPath = local && /^[\w-]+(?:\/[\w-]+)*$/.test(local) ? local : undefined;
  const patch = verification.patch ? readFileSync(join(path, "candidate.patch"), "utf8") : null;
  return { scan, verification, note, agentNote: handoff.agentNote, patch, replayPath, fix, gate, attempts };
}

function gateSentence({ verification, gate }) {
  const pull = gate?.pr ? "pull request #" + gate.pr.number : "its pull request";
  if (verification.status !== "verified") return verification.reason ?? "Tirion's fix did not pass every order, so nothing was opened.";
  switch (gate?.status) {
    case "merged": return "SonarQube passed " + pull + ". The fix is on " + gate.staging + " for your review.";
    case "passed": return "SonarQube passed " + pull + ". It waits for your review.";
    case "pending": return "SonarQube has not reported on " + pull + " yet.";
    case "unconfigured": return "Verified on a copy. Pull requests are off, so the patch is in this report.";
    default: return gate?.reason ?? "Verified on a copy.";
  }
}

// One line per failure: the latest visit decides what the developer sees.
function needsYou(cycles) {
  const latestByFailure = new Map();
  cycles.forEach((cycle, index) => {
    if (cycle.scan.witnesses.length) latestByFailure.set(cycle.scan.failureKey ?? cycle.scan.suite, index);
  });
  return [...latestByFailure.values()].map(index => {
    const cycle = cycles[index];
    const [first] = cycle.scan.witnesses;
    const links = [];
    if (cycle.gate?.pr?.url) links.push("[PR #" + cycle.gate.pr.number + "](" + cycle.gate.pr.url + ")");
    if (cycle.patch) links.push("[patch](cycle-" + (index + 1) + "/candidate.patch)");
    return "- **" + (cycle.scan.suite ?? "Local") + "** · `" + first.victim + "` failed after `" + first.predecessor + "` · " +
      gateSentence(cycle) + (links.length ? " · " + links.join(" · ") : "");
  });
}

const count = (number, one, many) => number + " " + (number === 1 ? one : many);

function overnight(cycles, counts) {
  const verified = new Set(cycles.filter(cycle => cycle.fix && cycle.verification.status === "verified")
    .map(cycle => cycle.scan.failureKey)).size;
  const held = new Set(cycles.filter(cycle => cycle.gate?.status === "held").map(cycle => cycle.gate.pr?.number)).size;
  return [
    "## Overnight", "",
    "- " + count(cycles.length, "scan", "scans") + " checked " + count(counts.orders, "test order", "test orders") + " and confirmed " +
      count(counts.uniqueFailures, "failing order", "failing orders") + ".",
    "- Tirion ran " + count(counts.tirionRuns, "time", "times") + ". " + count(verified, "fix", "fixes") + " passed every order on a copy.",
    "- " + count(counts.pullRequests, "pull request", "pull requests") + " opened, " + counts.merged + " merged into staging after SonarQube passed, " + held + " held.",
    "", "## Needs you", "", ...needsYou(cycles), ""
  ];
}

function tirionCell(fix) {
  if (!fix?.requested) return "—";
  const reused = fix.reusedFrom ? " (scan " + fix.reusedFrom + ")" : "";
  return "attempt " + fix.attempt + " · " + fix.status + reused;
}

function gateCell(gate) {
  if (!gate) return "—";
  return (gate.pr ? "#" + gate.pr.number + " · " : "") + gate.status;
}

function tableRow({ scan, verification, fix, gate }, n) {
  const name = (scan.suite ?? "Local").replaceAll("|", " ");
  return `| [${n}](cycle-${n}/scan.json) | ${name} | ${scan.pairsChecked} | ${scan.witnesses.length} | ${scan.intermittent.length} | [${verification.status}](cycle-${n}/verification.json) | ${tirionCell(fix)} | ${gateCell(gate)} |`;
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
    "", "[Interactive report](report.html) · [Run log](events.jsonl)", ""
  ];
  if (cycles.some(cycle => cycle.fix)) lines.push(...overnight(cycles, morningCounts(cycles)));
  lines.push(suites.size > 1 ? "## Latest handoff · " + latest.scan.suite : "## Latest handoff", "", latest.note, "");
  if (latest.agentNote) lines.push("Handoff agent's draft: " + latest.agentNote.replaceAll(/\s+/g, " "), "");
  const example = latest.scan.witnesses[0];
  if (example) lines.push("Reproduced twice · `" + example.predecessor + "` → `" + example.victim + "`", "");
  const { gate, reason, status, pairsChecked } = latest.verification;
  if (reason && !latest.note.includes(reason)) lines.push(reason, "");
  if (status === "verified") lines.push("All " + pairsChecked + " ordered pairs passed on the patched copy.", "");
  if (gate?.project) lines.push("SonarQube · " + (gate.revision ?? "default branch") + " · " + gate.status, "");
  if (latest.fix?.tirion?.session) lines.push("Tirion session `" + latest.fix.tirion.session + "` · attempt " + latest.fix.attempt + " (" + latest.fix.trigger + ")", "");
  if (latest.gate?.pr) lines.push("Pull request [#" + latest.gate.pr.number + "](" + latest.gate.pr.url + ") · gate " + latest.gate.status, "");
  const ready = latest.gate ? patchReady(latest) || latest.gate.status === "unconfigured" : !gate?.project || gate.status === "OK";
  if (latest.patch && status === "verified" && ready) lines.push("[Review the candidate patch](cycle-" + cycles.length + "/candidate.patch)", "");
  lines.push("| Scan | Suite | Orders | Confirmed | Intermittent | Decision | Tirion | Gate |",
    "| --- | --- | ---: | ---: | ---: | --- | --- | --- |");
  cycles.forEach((cycle, index) => lines.push(tableRow(cycle, index + 1)));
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
