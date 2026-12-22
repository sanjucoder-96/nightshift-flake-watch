import { describeTarget, nativeLead } from "./mutations.mjs";

// Decide whether Tirion should be asked for a fix. A static lead is only a hint for Tirion.
export function diagnose(fixture, scan) {
  const example = scan.witnesses[0];
  if (!example) return { action: "no-candidate", reason: "No order dependence was confirmed." };
  const site = scan.runner === "node:test" ? nativeLead(fixture, example) : describeTarget(fixture);
  if (scan.persistentFailures.length || scan.intermittent.length) {
    return { site, action: "needs-review", reason: "Resolve unstable or failing baselines before proposing a patch." };
  }
  return {
    action: "propose", site,
    reason: site?.reason ?? "No single statement explains it. Tirion reads the suite and the failing orders."
  };
}
