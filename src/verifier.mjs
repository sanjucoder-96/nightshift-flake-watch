// The verifier runs every ordered pair on Tirion's copy. A failed or rejected edit goes back
// to Tirion once, carried by Omega's verified-handoff protocol so the reason is explicit.
import { join, relative } from "node:path";
import { makeVerifiedHandoff } from "@future-agi/omega-core";
import { logEvent, readJson, writeAtomic } from "./artifacts.mjs";
import { projectRoot, saveFix, tirionAttempt, tirionSettings } from "./fixer.mjs";
import { reviewedSnapshot } from "./candidate.mjs";
import { probe } from "./probe.mjs";

export function verifyCandidate(directory, fix) {
  if (fix.status !== "candidate") return { status: fix.status, reason: fix.reason };
  const changed = { status: "needs-review", reason: "The reviewed files changed or are missing. Repeat the review and test run." };
  if (!reviewedSnapshot(directory, fix)) return changed;
  let result;
  try {
    result = probe(join(directory, fix.workspace));
  } catch {
    return { status: "failed", patch: "candidate.patch", reason: "The edited suite did not complete. Inspect the candidate in isolation." };
  }
  if (!reviewedSnapshot(directory, fix)) return changed;
  const passed = !result.persistentFailures.length && !result.witnesses.length && !result.intermittent.length;
  return { ...result, digest: fix.digest, patch: "candidate.patch", status: passed ? "verified" : "failed" };
}

function remainingFailures(verification) {
  const lines = verification.witnesses?.slice(0, 6).map(item =>
    item.predecessor + " -> " + item.victim + ": expected " + JSON.stringify(item.expected) +
    ", observed " + JSON.stringify(item.observed)) ?? [];
  if (verification.persistentFailures?.length) lines.push("Failing alone: " + verification.persistentFailures.join(", "));
  if (verification.intermittent?.length) lines.push("Unstable: " + verification.intermittent.map(order => order.join(" -> ")).join("; "));
  return lines.join("\n");
}

export function refutation(fix, verification) {
  if (fix.status === "rejected") {
    return makeVerifiedHandoff({ verified: false, refutation: {
      role: "Flake Watch guardrails", reason: fix.reason,
      evidence: "Only edits that keep every existing line of every test, unchanged and in place, are run. Add lines instead."
    } });
  }
  if (fix.status === "needs-review") {
    return makeVerifiedHandoff({ verified: false, refutation: {
      role: "Tirion supervisor", reason: fix.reason, evidence: "Finish inside this folder without asking for more access."
    } });
  }
  return makeVerifiedHandoff({ verified: false, refutation: {
    role: "Order-matrix verifier",
    reason: verification.reason ?? (verification.witnesses?.length ?? 0) + " ordered pairs still fail on your copy.",
    evidence: remainingFailures(verification)
  } });
}

export function proof(context, fix, verification) {
  const [first] = context.scan.witnesses;
  const copy = relative(projectRoot, join(context.directory, fix.workspace)).split("\\").join("/");
  return makeVerifiedHandoff({ verified: true, scoredHandoff: {
    verificationCommand: "npm run replay -- --fixture " + copy + " " + first.predecessor + " " + first.victim,
    observedOutput: "All " + verification.pairsChecked + " ordered pairs passed. Before the fix " +
      context.scan.witnesses.length + " failed.",
    reason: "Every test passed twice alone and in every order on Tirion's copy."
  } });
}

const retryable = fix => fix.requested && fix.trigger === "triage" && !/\(timed_out\)/.test(fix.reason ?? "");

export async function verifyFix(context) {
  const file = join(context.directory, "verification.json");
  const saved = readJson(file);
  if (saved) return saved;
  let fix = readJson(join(context.directory, "fix.json"));
  let verification = verifyCandidate(context.directory, fix);
  if (verification.status !== "verified" && retryable(fix) && tirionSettings().verifierRetries > 0) {
    const handoff = refutation(fix, verification);
    logEvent(context.logFile, "handoff", { from: handoff.refutation.role, to: "Tirion", reason: handoff.refutation.reason });
    const base = fix.status === "candidate" ? fix : undefined;
    fix = saveFix(context.directory, { ...await tirionAttempt(context, { trigger: "verifier", handoff, base }), previous: fix.attempt });
    logEvent(context.logFile, "fix-finished", {
      status: fix.status, attempt: fix.attempt, trigger: fix.trigger, files: fix.files, changedLines: fix.changedLines,
      tirionSession: fix.tirion?.session, reason: fix.reason
    });
    verification = verifyCandidate(context.directory, fix);
  }
  if (verification.status === "verified") verification.handoff = proof(context, fix, verification);
  writeAtomic(file, JSON.stringify(verification));
  return verification;
}
