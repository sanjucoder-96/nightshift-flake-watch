import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { readJson, writeAtomic } from "./artifacts.mjs";
import { findTarget } from "./mutations.mjs";
import { probe } from "./probe.mjs";

const promisifyExec = promisify(execFile);
const instructionsFile = fileURLToPath(new URL("./repair-instructions.txt", import.meta.url));

export function describeTarget(fixture) {
  const target = findTarget(fixture);
  if (!target) return null;
  const { filename, index, lines, kind, receiver, reason } = target;
  return { filename, line: index + 1, statement: lines[index].trim(), kind, receiver, reason };
}

function patchPath(fixture, filename) {
  const relative = path.relative(fileURLToPath(new URL("..", import.meta.url)), fixture);
  const prefix = /^examples\/[\w-]+$/.test(relative) ? relative : path.basename(fixture);
  return (/^[\w-]+$/.test(prefix) || prefix.startsWith("examples/")) ? prefix + "/" + filename : filename;
}

async function requestEdit(target, directory, witness, analysis) {
  const { filename, lines, index } = target;
  const tirionBin = process.env.TIRION_BIN || "tirion";
  const prompt = [
    "Prevent shared-state mutation in " + filename + ". " + target.reason,
    "Preserve all identifiers and return only the corrected JavaScript return statement ending in a semicolon.",
    "Evidence: " + JSON.stringify(witness),
    "Triage: " + analysis,
    "Current line: " + lines[index].trim()
  ].join("\n");
  const flags = [
    "--in-process",
    "--mode", "build",
    "--no-subagents",
    "--no-memory-auto-save",
    "--deny-tool", "*",
    "--instructions-file", instructionsFile,
    "--max-output-tokens", "120",
    "--max-model-requests", "1",
    "--prompt-permission-mode", "fail-on-ask",
    "--prompt", prompt
  ];
  const env = { ...process.env, TIRION_OFFLINE: "1" };
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  let result;
  try {
    result = await promisifyExec(tirionBin, flags, {
      cwd: directory, env, timeout: 300_000, shell: false, maxBuffer: 128 * 1024
    });
  } catch (error) {
    throw new Error("Tirion failed (" + (error.signal ?? error.code) + "). Check the CLI and local model settings.", { cause: error });
  }
  const answer = result.stdout.trim().replace(/^\x60{3}(?:javascript|js)?\n/, "").replace(/\n\x60{3}$/, "");
  const { expected } = target;
  if (answer.includes("\n") || answer.replaceAll(" ", "") !== expected.replaceAll(" ", "")) return null;
  return expected;
}

function createCandidate(fixture, directory, target, decision) {
  const { filename, index, indent, lines } = target;
  const candidateDir = path.join(directory, "candidate");
  fs.mkdirSync(candidateDir, { recursive: true });
  fs.cpSync(fixture, candidateDir, { recursive: true });
  const edited = lines.with(index, indent + decision);
  writeAtomic(path.join(candidateDir, filename), edited.join("\n") + "\n");

  const context = lines.map((line) => " " + line);
  context.splice(index, 1, "-" + lines[index], "+" + edited[index]);
  const sourcePath = patchPath(fixture, filename);
  const diff = [
    "--- a/" + sourcePath, "+++ b/" + sourcePath,
    "@@ -1," + lines.length + " +1," + lines.length + " @@", ...context, ""
  ];
  writeAtomic(path.join(directory, "candidate.patch"), diff.join("\n"));
  return { status: "candidate", patch: "candidate.patch", filename, decision, kind: target.kind, sourcePath };
}

export async function proposeRepair(fixture, directory, witness, analysis, site) {
  const previousProposalPath = path.join(directory, "proposal.json");
  const saved = readJson(previousProposalPath);
  if (saved) return saved;
  const target = findTarget(fixture);
  if (site && (!target || target.filename !== site.filename || target.index + 1 !== site.line ||
      target.lines[target.index].trim() !== site.statement)) {
    return { status: "needs-review", reason: "The repair site changed since the scan. Scan again." };
  }
  const decision = target && await requestEdit(target, directory, witness, analysis);
  const proposal = decision
    ? { ...createCandidate(fixture, directory, target, decision), requested: true }
    : { status: "needs-review", requested: Boolean(target), reason: target
      ? "The model response exceeded the permitted one-line edit."
      : "No unique, supported repair site. Inspect shared state and test cleanup. The source was left untouched." };
  writeAtomic(previousProposalPath, JSON.stringify(proposal));
  return proposal;
}

export function verifyRepair(directory, proposal) {
  if (proposal.status !== "candidate") {
    return proposal;
  }

  const candidateDir = path.join(directory, "candidate");
  let probeResult;
  try {
    probeResult = probe(candidateDir);
  } catch {
    return { status: "failed", patch: proposal.patch, reason: "The edited suite did not complete. Inspect the candidate in isolation." };
  }
  const passed = !probeResult.persistentFailures.length &&
    !probeResult.witnesses.length && !probeResult.intermittent.length;
  return { ...probeResult, patch: proposal.patch, status: passed ? "verified" : "failed" };
}
