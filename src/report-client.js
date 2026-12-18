const byId = (id) => document.getElementById(id);
const report = JSON.parse(byId("payload").textContent);
const { cycles, events, startedAt, finishedAt } = report;
const selectedCycle = byId("cycle");
const tabs = document.querySelectorAll("nav button");
const labels = {
  confirmed: "Reproduced twice", intermittent: "Intermittent", blocked: "Baseline failed",
  passed: "Passed", verified: "Verified", failed: "Failed", "needs-review": "Manual review",
  "no-candidate": "No candidate"
};

function element(tag, text, className) {
  const item = document.createElement(tag);
  item.textContent = text;
  if (className) item.className = className;
  return item;
}

function saveFile(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openDecision() {
  selectTab("repair");
  document.querySelector("nav").scrollIntoView({ block: "start" });
}

function selectTab(name) {
  for (const tab of tabs) {
    const selected = tab.dataset.view === name;
    tab.setAttribute("aria-pressed", String(selected));
    byId(tab.dataset.view).hidden = !selected;
  }
  selectedCycle.hidden = name === "events";
}

let selectedOrder;
function showPair(pair, witness, button) {
  selectedOrder = pair.order;
  for (const cell of byId("matrix").querySelectorAll("button")) {
    cell.setAttribute("aria-pressed", String(cell === button));
  }
  const detail = byId("detail");
  detail.replaceChildren(element("span", labels[pair.status], "pill " + pair.status),
    element("h2", pair.order.join(" → ")));
  if (witness) {
    detail.append(element("p", "Both tests passed alone. The second failed twice in this order."));
    const evidence = element("pre", "");
    for (const field of ["expected", "observed"]) {
      const value = witness[field];
      const display = typeof value === "string" ? value : JSON.stringify(value ?? "Unavailable");
      evidence.append(element("span", field + "  " + display));
    }
    if (witness.test) detail.append(element("p", witness.test));
    const current = cycles[Number(selectedCycle.value)];
    const action = element("button", current.patch ? "Review patch →" : "Review decision →");
    action.onclick = openDecision;
    detail.append(evidence, action);
  } else {
    const explanation = {
      passed: "Both tests passed in this order.",
      blocked: "At least one test did not reliably pass alone. Investigate the baseline first.",
      intermittent: "The failure signature changed between attempts. More evidence is needed."
    };
    detail.append(element("p", explanation[pair.status]));
  }
}

function renderMatrix(scan, after = false) {
  byId("original").setAttribute("aria-pressed", String(!after));
  byId("candidate").setAttribute("aria-pressed", String(after));
  const table = byId("matrix");
  table.replaceChildren();
  const header = table.insertRow();
  header.append(element("th", "First ↓"));
  for (const name of scan.cases) header.append(element("th", name));
  const symbols = { passed: "✓", confirmed: "×", intermittent: "?", blocked: "–" };
  let defaultCell;
  let preferred;
  for (const first of scan.cases) {
    const row = table.insertRow();
    row.append(element("th", first));
    for (const second of scan.cases) {
      const cell = row.insertCell();
      if (first === second) {
        cell.textContent = "—";
        continue;
      }
      const pair = scan.orders.find(({ order }) => order[0] === first && order[1] === second);
      const witness = scan.witnesses.find((item) => item.predecessor === first && item.victim === second);
      const button = element("button", symbols[pair.status], pair.status);
      button.setAttribute("aria-label", first + " then " + second + ", " + labels[pair.status]);
      button.onclick = () => showPair(pair, witness, button);
      if (selectedOrder?.[0] === first && selectedOrder[1] === second) preferred = { pair, witness, button };
      if (!defaultCell || (witness && !defaultCell.witness)) {
        defaultCell = { pair, witness, button };
      }
      cell.append(button);
    }
  }
  const choice = preferred ?? defaultCell;
  showPair(choice.pair, choice.witness, choice.button);
  byId("other").textContent = scan.persistentFailures.length
    ? "Also failing alone: " + scan.persistentFailures.join(", ") : "";
}

function renderPatch({ patch, verification }) {
  const section = byId("repair");
  section.replaceChildren(element("span", labels[verification.status] ?? verification.status, "pill " + verification.status),
    element("h2", patch ? "Tirion repair" : "Repair decision"));
  const hold = renderGate(section, verification.gate);
  renderDiff(section, verification, patch, hold);
}

function renderGate(section, gate) {
  const hold = gate?.project && gate.status !== "OK";
  const gateNote = gate?.revision
    ? "SonarQube · " + gate.revision.slice(0, 8) + " · " + gate.source + " · " + gate.status
    : gate?.project
    ? "SonarQube on the default branch · " + gate.status
    : "SonarQube on the default branch is unconfigured.";
  section.append(element("p", gateNote));
  for (const metric of gate?.failures ?? []) {
    section.append(element("p", metric.metricKey + " · " + metric.actualValue, "failed"));
  }
  if (gate?.project) {
    const dashboard = element("a", "Open SonarQube ↗");
    dashboard.href = "https://sonarcloud.io/project/overview?id=" + encodeURIComponent(gate.project);
    dashboard.target = "_blank";
    dashboard.rel = "noreferrer";
    section.append(dashboard);
  }
  if (hold) section.append(element("p", "Download paused until the project quality gate passes."));
  return hold;
}

function renderDiff(section, verification, patch, hold) {
  if (!patch) {
    section.append(element("p", verification.reason ?? "No patch was applied. Review the evidence in Test orders."));
    return;
  }
  const diff = element("pre", "");
  for (const line of patch.split("\n")) {
    const style = line.startsWith("+") ? "added" : line.startsWith("-") ? "removed" : "";
    diff.append(element("span", line, style));
  }
  const check = verification.status === "verified"
    ? "All " + verification.pairsChecked + " orders passed on a separate copy. Review before applying."
    : "The candidate failed verification. Inspect the diff and rerun the tests.";
  section.append(element("p", check), diff);
  if (verification.status === "verified" && !hold) {
    const download = element("button", "Download patch ↓");
    download.onclick = () => saveFile("candidate.patch", patch);
    section.append(download);
  }
}

function renderFinding({ scan, verification, patch }) {
  const example = scan.witnesses[0];
  const verified = verification.status === "verified";
  const count = scan.witnesses.length;
  const unstable = scan.intermittent.length + scan.persistentFailures.length;
  const failures = count + " of " + scan.pairsChecked + " orders reproduced a failure.";
  byId("headline").textContent = verified ? count + " → 0 failing orders" : "Morning report";
  byId("summary").textContent = verified
    ? "All " + scan.pairsChecked + " orders passed on the patched copy. Your source is unchanged."
    : failures + (unstable ? " Some results need investigation." : "");
  byId("category").textContent = (scan.runner ?? "adapter") + "  /  " + (labels[verification.status] ?? verification.status);
  byId("cause").textContent = example ? example.predecessor + " → " + example.victim
    : unstable ? "Investigate unstable tests first" : "No confirmed order dependency";
  const target = patch?.match(/^-\s*return Object\.assign\(([\w$]+),/m)?.[1];
  byId("reason").textContent = target
    ? "Object.assign writes into " + target + ". The proposed change copies it before applying overrides."
    : verification.reason ?? "Review the individual results in the matrix below.";
  const action = byId("action");
  action.textContent = patch ? "Review patch →" : "View decision →";
  action.onclick = openDecision;
}

function renderCycle() {
  const cycle = cycles[Number(selectedCycle.value)];
  const { scan, verification, note } = cycle;
  const first = scan.witnesses[0];
  selectedOrder = first && [first.predecessor, first.victim];
  renderFinding(cycle);
  byId("note").textContent = note;
  byId("compare").hidden = !verification.orders;
  byId("original").onclick = () => renderMatrix(scan);
  byId("candidate").onclick = () => renderMatrix(verification, true);
  renderMatrix(scan);
  renderPatch(cycle);
}

function initialize() {
  const start = new Date(startedAt);
  byId("date").textContent = start.toLocaleDateString("en-GB", {
    day: "numeric", month: "long", year: "numeric", timeZone: "UTC"
  }) + "  /  " + start.toISOString().slice(11, 16) + " UTC";
  byId("status").textContent = finishedAt ? "Complete" : "In progress";
  byId("run").textContent = report.id;
  if (events[0].event === "local-scan-started") byId("noteTitle").textContent = "Scan notes";
  const elapsed = Math.floor(((finishedAt ?? Date.parse(events.at(-1).timestamp)) - startedAt) / 1000);
  const duration = elapsed >= 3600 ? Math.floor(elapsed / 3600) + "h " + Math.floor(elapsed / 60 % 60) + "m"
    : Math.floor(elapsed / 60) + "m " + elapsed % 60 + "s";
  const metrics = [
    ["Shift duration", duration], ["Scans", cycles.length],
    ["Orders checked", cycles.reduce((sum, cycle) => sum + cycle.scan.pairsChecked, 0)],
    ["Restarts", events.filter((event) => event.event === "shift-resumed").length]
  ];
  for (const [label, value] of metrics) {
    const metric = element("div", "", "metric");
    metric.append(element("span", label), element("strong", value));
    byId("stats").append(metric);
  }
  byId("events").append(element("h2", "Shift timeline · UTC"));
  const recovered = events.find(row => row.event === "workflow-resumed");
  if (recovered) {
    byId("events").append(element("p", "Omega resumed at " + recovered.next.join(", ") +
      ". Completed scans across the run · " + events.filter(row => row.event === "scan-finished").length, "resume"));
  }
  for (const { event, timestamp, ...fields } of events) {
    const details = element("details", "");
    const summary = element("summary", event.replaceAll("-", " "));
    summary.prepend(element("code", timestamp.slice(11, 19)));
    details.append(summary, element("pre", JSON.stringify({ timestamp, ...fields }, null, 2)));
    byId("events").append(details);
  }
  byId("log").onclick = () => saveFile("events.jsonl", events.map((row) => JSON.stringify(row)).join("\n") + "\n");
  for (const tab of tabs) tab.onclick = () => selectTab(tab.dataset.view);
  for (let index = cycles.length - 1; index >= 0; index--) {
    selectedCycle.add(new Option("Scan " + (index + 1), String(index)));
  }
  selectedCycle.onchange = renderCycle;
  renderCycle();
  selectTab("orders");
}

initialize();
