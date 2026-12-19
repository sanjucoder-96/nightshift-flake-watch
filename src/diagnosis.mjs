import { nativeLead } from "./mutations.mjs";
import { describeTarget } from "./repair.mjs";

export function diagnose(fixture, scan) {
  const example = scan.witnesses[0];
  if (!example) return { action: "no-candidate", reason: "No order dependence was confirmed." };
  const site = scan.runner === "node:test" ? nativeLead(fixture, example) : describeTarget(fixture);
  if (scan.persistentFailures.length || scan.intermittent.length) {
    return { site, action: "needs-review", reason: "Resolve unstable or failing baselines before proposing a patch." };
  }
  if (!site || scan.runner === "node:test") {
    return {
      site, action: "needs-review",
      reason: site?.reason ?? "No unique supported repair site. Check shared state and test cleanup."
    };
  }
  return { action: "propose", site, reason: site.reason };
}
