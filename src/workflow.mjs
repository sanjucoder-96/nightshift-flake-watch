import { join } from "node:path";
import {
  AgentWorkflowRunner, ChatCompletionsCompatibleProvider, OmegaRuntime, ProviderRegistry,
  ToolRegistry, agentStep, defineWorkflow, inputStep, outputStep, tool, toolStep
} from "@future-agi/omega-core";
import { readQualityGate, revisionGate } from "./quality.mjs";
import { probe } from "./probe.mjs";
import { proposeRepair, suspectLine, verifyRepair } from "./repair.mjs";
import { writeAtomic, readJson, logEvent } from "./artifacts.mjs";

function buildWorkflow() {
  const model = new ChatCompletionsCompatibleProvider({
    id: "local-qwen",
    baseUrl: process.env.NIGHTSHIFT_MODEL_URL || "http://127.0.0.1:9931/v1",
    model: process.env.NIGHTSHIFT_MODEL || "qwen3-4b",
    defaultMaxOutputTokens: 128,
    totalTimeoutMs: 180_000
  });

  const triageSpec = {
    id: "triage",
    name: "Triage",
    instructions: "Use only the evidence. If suspectLine is present, explain the shared target and suggest a fresh object. Otherwise identify the observed order dependency and suggest inspecting shared state without assuming a mutation mechanism. At most 35 words.",
    model: model.id,
    tools: []
  };

  const handoffSpec = {
    id: "handoff",
    name: "Handoff",
    instructions: "Write a two-sentence morning note for a developer. Report only supplied facts. For needs-review, state no edit was made. If verified mention the local patch needs human review. Never claim a merge or a SonarQube pass.",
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
      toolStep("repair", "repair", { arguments: { analysis: "{{nodes.triage.content}}" } }),
      agentStep("handoff", handoffSpec, { input: "Evidence and repair verification: {{nodes.repair.content.summary}}" }),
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

function buildTools({ fixture, directory, logFile, offset, revision }) {
  const scanFile = join(directory, "scan.json");
  const tools = new ToolRegistry();
  tools.register(tool({
    name: "scan",
    description: "Scan a fixture for flake issues",
    inputSchema: {},
    execute() {
      const result = readJson(scanFile) ?? probe(fixture, offset);
      writeAtomic(scanFile, JSON.stringify(result));
      const evidence = { ...compactEvidence(result), suspectLine: result.runner === "node:test" ? null : suspectLine(fixture) };
      logEvent(logFile, "scan-finished", evidence);
      return { summary: JSON.stringify(evidence) };
    }
  }));

  tools.register(tool({
    name: "repair",
    description: "Propose and verify a repair based on scan evidence",
    inputSchema: { analysis: "string" },
    async execute({ analysis }) {
      const scan = readJson(scanFile);
      const witness = scan.witnesses[0];
      logEvent(logFile, "repair-in-flight", { analysis });
      const { SONAR_PROJECT_KEY: project, SONAR_GITHUB_REPO: repo } = process.env;
      const gate = project && repo ? await revisionGate(project, repo, revision) : await readQualityGate(project);
      logEvent(logFile, "sonarqube", gate);
      const proposal = witness
        ? await proposeRepair(fixture, directory, witness, analysis)
        : { status: "no-candidate" };
      logEvent(logFile, proposal.requested ? "tirion-review" : "repair-skipped", {
        status: proposal.status, decision: proposal.decision, reason: proposal.reason
      });
      const verification = { ...verifyRepair(directory, proposal), gate };
      writeAtomic(join(directory, "verification.json"), JSON.stringify(verification));
      const result = {
        analysis, scan: compactEvidence(scan), status: verification.status,
        retestedOrders: verification.pairsChecked, remaining: verification.witnesses?.length,
        mainQualityGate: gate.status
      };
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

// A generated note may imply a patch exists. Only present it for a verified candidate.
export function handoffNote(directory, draft) {
  const { status } = readJson(join(directory, "verification.json"));
  if (status === "verified") return draft;
  if (status === "failed") return "The proposed edit failed verification. Do not apply it.";
  const { witnesses } = readJson(join(directory, "scan.json"));
  if (!witnesses.length) return "No order dependency was confirmed. No patch was created.";
  const { predecessor, victim } = witnesses[0];
  return victim + " passed alone and failed twice after " + predecessor +
    ". Check which settings the first test leaves behind. No patch was created.";
}
