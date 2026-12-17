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

function selectTab(name) {
  for (const tab of tabs) {
    const selected = tab.dataset.view === name;
    tab.setAttribute("aria-pressed", String(selected));
    byId(tab.dataset.view).hidden = !selected;
  }
  selectedCycle.hidden = name === "events";
}

function showPair(pair, witness, button) {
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
      evidence.append(element("span", field + "  " + JSON.stringify(witness[field] ?? "Unavailable")));
    }
    const action = element("button", "Review patch →");
    action.onclick = () => selectTab("repair");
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

function renderMatrix(scan) {
  const table = byId("matrix");
  table.replaceChildren();
  const header = table.insertRow();
  header.append(element("th", "First ↓"));
  for (const name of scan.cases) header.append(element("th", name));
  const symbols = { passed: "✓", confirmed: "×", intermittent: "?", blocked: "–" };
  let defaultCell;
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
      if (!defaultCell || (witness && !defaultCell.witness)) {
        defaultCell = { pair, witness, button };
      }
      cell.append(button);
    }
  }
  showPair(defaultCell.pair, defaultCell.witness, defaultCell.button);
  byId("other").textContent = scan.persistentFailures.length
    ? "Also failing alone: " + scan.persistentFailures.join(", ") : "";
}

function renderPatch({ patch, verification }) {
  const section = byId("repair");
  section.replaceChildren(element("span", labels[verification.status] ?? verification.status, "pill " + verification.status),
    element("h2", "Tirion repair"));
  const gate = verification.gate;
  const hold = gate?.project && gate.status !== "OK";
  const gateNote = gate?.project
    ? "SonarQube on the default branch · " + gate.status
    : "SonarQube on the default branch is unconfigured.";
  section.append(element("p", gateNote));
  if (hold) section.append(element("p", "Download paused until the project quality gate passes."));
  if (!patch) {
    section.append(element("p", "No patch was applied. Review the evidence in Test orders."));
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

function renderCycle() {
  const cycle = cycles[Number(selectedCycle.value)];
  const { scan, verification, note } = cycle;
  const count = scan.witnesses.length;
  const action = verification.status === "verified" ? "One verified patch awaits review."
    : "Repair status · " + (labels[verification.status] ?? verification.status);
  byId("summary").textContent = count + " failing test " + (count === 1 ? "order" : "orders") +
    " reproduced. " + action;
  byId("note").textContent = note;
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
