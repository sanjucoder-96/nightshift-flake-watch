// Count individual orders across scans. A rotated starting pair must not change the totals.
const readyGates = new Set(["merged", "passed"]);

// A patch is ready once SonarQube passed it: on its pull request (v0.2) or, for v0.1 runs, on main.
export function patchReady({ verification, gate }) {
  if (verification.status !== "verified") return false;
  return gate ? readyGates.has(gate.status) : verification.gate?.status === "OK";
}

// Tirion runs, pull requests and merges. A reused fix was counted on its first scan.
function countFixes(cycles) {
  let tirionRuns = 0;
  const pullRequests = new Set();
  const merged = new Set();
  for (const { fix, gate, attempts } of cycles) {
    if (fix && !fix.reusedFrom) tirionRuns += attempts?.length ?? 0;
    if (gate?.pr) pullRequests.add(gate.pr.number);
    if (gate?.status === "merged") merged.add(gate.pr?.number);
  }
  return { tirionRuns, pullRequests: pullRequests.size, merged: merged.size };
}

export function morningCounts(cycles) {
  let orders = 0;
  let retests = 0;
  let holds = 0;
  const uniqueFailures = new Set();
  const uniquePatches = new Set();
  for (const cycle of cycles) {
    const { scan, verification, patch } = cycle;
    orders += scan.pairsChecked;
    for (const { predecessor, victim } of scan.witnesses) {
      uniqueFailures.add(JSON.stringify([scan.suite, predecessor, victim]));
    }
    if (verification.status === "needs-review") holds++;
    if (verification.status !== "verified") continue;
    retests += verification.orders?.length ?? 0;
    if (patchReady(cycle) && patch?.trim()) uniquePatches.add(patch);
  }
  return { orders, uniqueFailures: uniqueFailures.size, uniquePatches: uniquePatches.size, retests, holds, ...countFixes(cycles) };
}
