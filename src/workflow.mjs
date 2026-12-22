import { existsSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import {
  AgentWorkflowRunner, ChatCompletionsCompatibleProvider, OmegaRuntime, ProviderRegistry,
  ToolRegistry, agentStep, defineWorkflow, inputStep, outputStep, tool, toolStep
} from "@future-agi/omega-core";
import { probe } from "./probe.mjs";
import { diagnose } from "./diagnosis.mjs";
import { requestFix, saveFix, tirionAttempt } from "./fixer.mjs";
import { proof, verifyCandidate, verifyFix } from "./verifier.mjs";
import { gateFix } from "./gatekeeper.mjs";
import { failureKey, ledgerEntry, recordOutcome, reusable } from "./ledger.mjs";
import { writeAtomic, readJson, logEvent } from "./artifacts.mjs";

// Roles: the scanner and verifier are deterministic tools, Triage and Handoff are Omega agents on a
// local model, and Tirion is the only role that writes code, supervised as an Omega subagent.
function buildWorkflow() {
  const model = new ChatCompletionsCompatibleProvider({
    id: "local-qwen",
    baseUrl: process.env.NIGHTSHIFT_MODEL_URL || "http://127.0.0.1:9931/v1",
    model: process.env.NIGHTSHIFT_MODEL || "qwen3-4b",
    defaultMaxOutputTokens: 160,
    totalTimeoutMs: 180_000
  });

  const triageSpec = {
    id: "triage",
    name: "Triage",
    instructions: "Explain the failure for the engineer who will fix it, in one or two sentences, using the exact receiver and statement in diagnosis.site when there is one. Name the predecessor and the victim. For a library call, state a hypothesis only. If no site exists, describe the observation without guessing a cause. Do not invent variables.",
    model: model.id,
    tools: []
  };

  const handoffSpec = {
    id: "handoff",
    name: "Handoff",
    instructions: "Write the morning note for the developer in at most two sentences, using only the evidence: which order failed, what Tirion changed, whether every order passed on the copy, and what the SonarQube gate decided on the pull request. Name the pull request number when there is one. Never claim a merge, a pass or a pull request that the evidence does not show.",
    model: model.id,
    tools: []
  };

  const workflow = defineWorkflow({
    id: "flake-watch",
    name: "Flake Watch",
    steps: [
      inputStep(),
      toolStep("scan", "scan", { arguments: {} }),
      agentStep("triage", triageSpec, { input: "Scan evidence: {{nodes.scan.content.summary}}" }),
      toolStep("fix", "fix", { arguments: { analysis: "{{nodes.triage.content}}" } }),
      toolStep("verify", "verify", { arguments: { analysis: "{{nodes.triage.content}}" } }),
      toolStep("gate", "gate", { arguments: { analysis: "{{nodes.triage.content}}" } }),
      agentStep("handoff", handoffSpec, { input: "Evidence: {{nodes.gate.content.summary}}" }),
      outputStep("output", { inputFrom: "nodes.handoff.content" })
    ]
  }).workflow;

  return { model, workflow, agents: [triageSpec, handoffSpec] };
}

function compactEvidence(scan) {
  return {
    isolated: scan.isolated, pairsChecked: scan.pairsChecked, confirmed: scan.witnesses.length,
    example: scan.witnesses[0], intermittent: scan.intermittent.length,
    persistentFailures: scan.persistentFailures.length
  };
}

function compactFix(fix) {
  return {
    status: fix.status, attempt: fix.attempt, trigger: fix.trigger, files: fix.files, changedLines: fix.changedLines,
    tirionSession: fix.tirion?.session, tirionNote: fix.tirion?.finalText, reason: fix.reason, reusedFrom: fix.reusedFrom
  };
}

// A repeated failure reuses the earlier cycle's fix, verification and settled gate.
function reuseEarlier(context, entry) {
  const from = join(context.runDirectory, "cycle-" + entry.cycle);
  const earlier = readJson(join(from, "fix.json"));
  const local = name => relative(context.directory, join(from, name)).split("\\").join("/");
  const fix = { ...earlier, reusedFrom: entry.cycle };
  if (earlier.workspace) fix.workspace = local(earlier.workspace);
  if (earlier.patch) fix.patch = local(earlier.patch);
  const verification = readJson(join(from, "verification.json"));
  if (verification) writeAtomic(join(context.directory, "verification.json"), JSON.stringify({ ...verification, reusedFrom: entry.cycle }));
  // A settled gate is reused. A pending or failed call is checked again on this visit.
  const gateCycle = entry.gateCycle ?? entry.cycle;
  const gate = readJson(join(context.runDirectory, "cycle-" + gateCycle, "gate.json"));
  if (gate && settledGates.has(gate.status)) {
    writeAtomic(join(context.directory, "gate.json"), JSON.stringify({ ...gate, reusedFrom: gateCycle }));
  }
  return saveFix(context.directory, fix);
}

const settledGates = new Set(["merged", "passed", "held", "closed", "unconfigured", "stale-base", "skipped"]);

async function sonarRepair(context, handoff) {
  const current = readJson(join(context.directory, "fix.json"));
  const repaired = await tirionAttempt(context, { trigger: "sonarqube", handoff, base: current });
  logEvent(context.logFile, "fix-finished", compactFix(repaired));
  const verification = verifyCandidate(context.directory, repaired);
  logEvent(context.logFile, "verify-finished", {
    status: verification.status, retestedOrders: verification.pairsChecked, remaining: verification.witnesses?.length, trigger: "sonarqube"
  });
  if (verification.status === "verified") {
    saveFix(context.directory, { ...repaired, previous: current.attempt });
    verification.handoff = proof(context, repaired, verification);
    writeAtomic(join(context.directory, "verification.json"), JSON.stringify(verification));
  }
  return { fix: repaired, verification };
}

function cycleSummary(context, gate) {
  const fix = readJson(join(context.directory, "fix.json"));
  const verification = readJson(join(context.directory, "verification.json"));
  return {
    fix, verification,
    result: {
      scan: compactEvidence(context.scan), diagnosis: context.scan.diagnosis, fix: compactFix(fix),
      status: verification.status, retestedOrders: verification.pairsChecked, remaining: verification.witnesses?.length,
      gate: gate.status, pullRequest: gate.pr?.number, sonarqube: gate.check?.status
    }
  };
}

function buildTools(options) {
  const { fixture, directory, logFile, offset, suite } = options;
  const runDirectory = options.runDirectory ?? dirname(directory);
  const scanFile = join(directory, "scan.json");
  const context = analysis => ({
    fixture, suite, directory, logFile, runDirectory, analysis,
    runId: options.runId ?? basename(runDirectory), cycle: options.cycle ?? 1,
    scan: readJson(scanFile), failureKey: readJson(scanFile).failureKey
  });
  const tools = new ToolRegistry();
  tools.register(tool({
    name: "scan",
    description: "Run every test alone and in every order, and confirm each failure twice",
    inputSchema: {},
    execute() {
      const result = readJson(scanFile) ?? probe(fixture, offset);
      result.suite = suite;
      result.diagnosis ??= diagnose(fixture, result);
      result.failureKey ??= failureKey(fixture, result);
      writeAtomic(scanFile, JSON.stringify(result));
      const evidence = { ...compactEvidence(result), diagnosis: result.diagnosis };
      logEvent(logFile, "scan-finished", evidence);
      return { summary: JSON.stringify(evidence) };
    }
  }));

  tools.register(tool({
    name: "fix",
    description: "Ask Tirion, supervised by Omega, to write a fix in a sealed copy of the suite",
    inputSchema: { analysis: "string" },
    async execute({ analysis }) {
      const cycleContext = context(analysis);
      const entry = ledgerEntry(runDirectory, cycleContext.failureKey);
      const fresh = !existsSync(join(directory, "fix.json"));
      const reuse = fresh && cycleContext.scan.witnesses.length > 0 && reusable(entry);
      if (fresh) logEvent(logFile, "fix-started", { analysis, reuseFromCycle: reuse ? entry.cycle : undefined });
      const fix = reuse ? reuseEarlier(cycleContext, entry) : await requestFix(cycleContext);
      const result = compactFix(fix);
      logEvent(logFile, "fix-finished", result);
      return { summary: JSON.stringify(result) };
    }
  }));

  tools.register(tool({
    name: "verify",
    description: "Run every ordered pair on Tirion's copy and send a failed edit back to Tirion once",
    inputSchema: { analysis: "string" },
    async execute({ analysis }) {
      const verification = await verifyFix(context(analysis));
      const result = {
        status: verification.status, retestedOrders: verification.pairsChecked,
        remaining: verification.witnesses?.length, reason: verification.reason, reusedFrom: verification.reusedFrom
      };
      logEvent(logFile, "verify-finished", result);
      return { summary: JSON.stringify(result) };
    }
  }));

  tools.register(tool({
    name: "gate",
    description: "Open a pull request and merge into staging only after SonarQube's gate passes",
    inputSchema: { analysis: "string" },
    async execute({ analysis }) {
      const cycleContext = context(analysis);
      const gate = await gateFix(cycleContext, { repair: handoff => sonarRepair(cycleContext, handoff) });
      logEvent(logFile, "gate-finished", {
        status: gate.status, pr: gate.pr, branch: gate.branch, sonarqube: gate.check?.status, reason: gate.reason
      });
      const { fix, verification, result } = cycleSummary(cycleContext, gate);
      if (!fix.reusedFrom && cycleContext.scan.witnesses.length) {
        recordOutcome(runDirectory, cycleContext.failureKey, {
          cycle: cycleContext.cycle, suite, fix: fix.status, verification: verification.status, gate: gate.status, gateCycle: undefined
        });
      } else if (fix.reusedFrom && !gate.reusedFrom) {
        recordOutcome(runDirectory, cycleContext.failureKey, { gate: gate.status, gateCycle: cycleContext.cycle, reused: true });
      }
      logEvent(logFile, "repair-finished", result);
      return { summary: JSON.stringify(result) };
    }
  }));
  return tools;
}

export async function runCycle(options) {
  const { directory, logFile } = options;
  const checkpointFile = join(directory, "checkpoint.json");
  const saved = readJson(checkpointFile);
  if (saved?.phase === "finished") return handoffNote(directory, saved.state.nodes.output);

  const { workflow, agents, model } = buildWorkflow();
  const tools = buildTools(options);
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(model) });
  function onEvent(event) {
    if (event.kind !== "workflow.checkpointed") return;
    const { checkpoint } = event;
    writeAtomic(checkpointFile, JSON.stringify(checkpoint));
    logEvent(logFile, "checkpoint", {
      phase: checkpoint.phase, completed: checkpoint.completedNodeIds, next: checkpoint.nextNodeIds
    });
  }
  const runner = new AgentWorkflowRunner({ runtime, agents, onEvent, journal: false });
  if (saved) logEvent(logFile, "workflow-resumed", { next: saved.nextNodeIds });
  const result = saved
    ? await runner.resume(workflow, { input: saved.state.input }, { checkpoint: saved })
    : await runner.run(workflow, { input: {} });
  if (result.status !== "succeeded") {
    const failure = result.steps.findLast((step) => step.error);
    throw new Error(failure ? failure.nodeId + " failed: " + failure.error : "Workflow " + result.status);
  }
  return handoffNote(directory, result.output);
}

function outcomeNote(gate, verification) {
  const passed = "Tirion's fix passed all " + verification.pairsChecked + " orders on a copy";
  const pull = gate.pr ? " on pull request #" + gate.pr.number : "";
  switch (gate.status) {
    case "merged": return passed + " and SonarQube's gate" + pull + ". It is on " + gate.staging + " for your review.";
    case "passed": return passed + " and SonarQube's gate" + pull + ". It waits for your review.";
    case "pending": return passed + ". SonarQube has not reported" + pull + " yet.";
    case "held": return passed + ", but it stays out of " + gate.staging + ". " + gate.reason;
    case "unconfigured": return passed + ". Pull requests are off, so the patch waits in this report.";
    default: return passed + ". " + (gate.reason ?? "");
  }
}

// The measured outcome comes first. The agent's draft is kept next to it, never in its place.
export function handoffNote(directory, draft) {
  const verification = readJson(join(directory, "verification.json"));
  const gate = readJson(join(directory, "gate.json"));
  const { witnesses, diagnosis } = readJson(join(directory, "scan.json"));
  let note;
  if (verification.status === "verified") {
    note = outcomeNote(gate ?? { status: "unconfigured" }, verification);
  } else if (witnesses.length) {
    const { predecessor, victim } = witnesses[0];
    const reason = verification.status === "failed"
      ? "Tirion's fix still failed " + (verification.witnesses?.length ?? "some") + " orders, so it was not proposed."
      : verification.reason ?? diagnosis?.reason ?? "";
    note = victim + " failed twice after " + predecessor + ". " + reason + " No patch was proposed.";
  } else {
    note = "No order dependency was confirmed. Nothing was sent to Tirion.";
  }
  return { note: note.replaceAll(/\s+/g, " ").trim(), agentNote: typeof draft === "string" ? draft : undefined };
}
