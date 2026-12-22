// A log can show a scheduled pause or a missed update, but cannot prove process liveness.
function phase(last, nextAt, now) {
  if (last.event === "shift-finished") return "Finished";
  if (last.event === "shift-error") return "Stopped with error";
  if (nextAt > now) return "Scheduled wait";
  if (nextAt && now - nextAt > 60_000) return "Next scan overdue";
  if (now - Date.parse(last.timestamp) > 16 * 60_000) return "No recent activity";
  if (last.event === "checkpoint") return last.next?.[0] ?? "Saving results";
  if (["fix-in-flight", "fix-running", "fix-waiting"].includes(last.event)) return "Tirion is writing a fix (attempt " + last.attempt + ")";
  if (["gate-in-flight", "branch-pushed", "pull-request", "gate-waiting"].includes(last.event)) {
    const pull = last.pr?.number ?? last.pr ?? last.number;
    return "Waiting for SonarQube" + (pull ? " on pull request #" + pull : "");
  }
  return last.event;
}

export function progress(rows, state, now = Date.now()) {
  const first = rows[0];
  const last = rows.at(-1);
  const nextAt = last.event === "cycle-finished" && state?.completed === last.cycle
    ? state.nextAt : undefined;
  const count = event => rows.filter(row => row.event === event).length;
  const cycle = rows.findLast(row => row.event === "cycle-started");
  const result = rows.findLast(row => row.event === "repair-finished");
  const gate = rows.findLast(row => row.event === "gate-finished" || row.event === "sonarqube");
  const pulls = new Set(rows.filter(row => row.event === "pull-request").map(row => row.number));
  const merged = new Set(rows.filter(row => row.event === "gate-finished" && row.status === "merged").map(row => row.pr?.number));
  return {
    phase: phase(last, nextAt, now), started: first.timestamp, target: first.deadline,
    lastEvent: last.event, updated: last.timestamp,
    nextScan: nextAt ? new Date(nextAt).toISOString() : undefined,
    latestSuite: cycle?.suite, scans: count("cycle-finished"), resumptions: count("shift-resumed"),
    errors: count("shift-error"), lastRepair: result?.status, gate: gate?.status ?? result?.mainQualityGate,
    tirionRuns: count("fix-in-flight") || undefined, pullRequests: pulls.size || undefined, mergedToStaging: merged.size || undefined
  };
}

function addCycle(stats, { scan, result }) {
  stats.cycles++;
  stats.orders += scan?.pairsChecked ?? 0;
  stats.confirmed += scan?.confirmed ?? 0;
  stats.retested += result?.retestedOrders ?? 0;
  if (result?.status === "verified") stats.verified++;
  if (result?.status === "needs-review") stats.review++;
  if (result?.gate) stats.gated = (stats.gated ?? 0) + (["merged", "passed"].includes(result.gate) ? 1 : 0);
}

// Count a repair only once the handoff has finished. Repeated observations are not unique bugs.
export function suiteTotals(rows) {
  const totals = new Map();
  let current;
  for (const row of rows) {
    if (row.event === "cycle-started") current = { ...row };
    if (!current) continue;
    if (row.event === "scan-finished") current.scan = row;
    if (row.event === "repair-finished") current.result = row;
    if (row.event !== "cycle-finished" || current.cycle !== row.cycle) continue;
    const suite = current.suite ?? "Original suite";
    const stats = totals.get(suite) ?? { suite, cycles: 0, orders: 0, confirmed: 0, verified: 0, review: 0, retested: 0 };
    addCycle(stats, current);
    totals.set(suite, stats);
    current = undefined;
  }
  return [...totals.values()];
}
