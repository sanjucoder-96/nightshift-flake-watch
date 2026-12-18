import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { readJson, writeAtomic } from "./artifacts.mjs";
import { probe } from "./probe.mjs";

const promisifyExec = promisify(execFile);
const instructionsFile = fileURLToPath(new URL("./repair-instructions.txt", import.meta.url));
const assign = /^(\s*)return Object\.assign\(([a-zA-Z_$][\w$]*), *([a-zA-Z_$][\w$]*)\);$/;

export function suspectLine(fixture) {
  const target = findTarget(fixture);
  return target && target.lines[target.index].trim();
}

function findTarget(fixture) {
  if (!fs.existsSync(path.join(fixture, "test-cases.json"))) return null;
  let target;
  for (const file of fs.readdirSync(fixture, { withFileTypes: true })) {
    if (!file.isFile()) return null;
    if (!file.name.endsWith(".mjs") || file.name === "cases.mjs") continue;
    if (!/^[\w.-]+$/.test(file.name)) return null;
    const source = fs.readFileSync(path.join(fixture, file.name), "utf8");
    if (!source.endsWith("\n")) continue;
    const lines = source.slice(0, -1).split("\n");
    for (const [index, line] of lines.entries()) {
      const match = line.match(assign);
      if (!match) continue;
      if (target) return null;
      const [, indent, firstIdentifier, secondIdentifier] = match;
      target = { filename: file.name, lines, index, indent, firstIdentifier, secondIdentifier };
    }
  }
  return target;
}

async function requestEdit(target, directory, witness, analysis) {
  const { filename, lines, index } = target;
  const tirionBin = process.env.TIRION_BIN || "tirion";
  const prompt = [
    "Fix the Object.assign call in " + filename + " to prevent shared defaults leaking across tests.",
    "Preserve both identifiers and return only the corrected JavaScript return statement ending in a semicolon.",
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
  const expected = "return Object.assign({}, " + target.firstIdentifier + ", " + target.secondIdentifier + ");";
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
  const diff = [
    "--- a/fixture/" + filename, "+++ b/fixture/" + filename,
    "@@ -1," + lines.length + " +1," + lines.length + " @@", ...context, ""
  ];
  writeAtomic(path.join(directory, "candidate.patch"), diff.join("\n"));
  return { status: "candidate", patch: "candidate.patch", filename, decision };
}

export async function proposeRepair(fixture, directory, witness, analysis) {
  const previousProposalPath = path.join(directory, "proposal.json");
  const saved = readJson(previousProposalPath);
  if (saved) return saved;
  const target = findTarget(fixture);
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
  const probeResult = probe(candidateDir);
  const passed = !probeResult.persistentFailures.length &&
    !probeResult.witnesses.length && !probeResult.intermittent.length;
  return { ...probeResult, patch: proposal.patch, status: passed ? "verified" : "failed" };
}
