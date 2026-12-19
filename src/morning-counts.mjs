// Count individual orders across scans. A rotated starting pair must not change the totals.
export function morningCounts(cycles) {
  let orders = 0;
  const uniqueFailures = new Set();
  const uniquePatches = new Set();
  let retests = 0;
  let holds = 0;

  for (const { scan, verification, patch } of cycles) {
    orders += scan.pairsChecked;
    for (const { predecessor, victim } of scan.witnesses) {
      uniqueFailures.add(JSON.stringify([scan.suite, predecessor, victim]));
    }
    if (verification.status === "needs-review") holds++;
    if (verification.status !== "verified") continue;
    retests += verification.orders?.length ?? 0;
    if (verification.gate?.status === "OK" && patch?.trim()) uniquePatches.add(patch);
  }
  return { orders, uniqueFailures: uniqueFailures.size, uniquePatches: uniquePatches.size, retests, holds };
}
