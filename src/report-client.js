const byId = (id) => document.getElementById(id);
const report = JSON.parse(byId("payload").textContent);
const { cycles, events, startedAt, finishedAt } = report;
const selectedCycle = byId("cycle");
const latest = new Map();
cycles.forEach(({ scan }, index) => latest.set(scan.suite ?? report.id, index));
const multiple = latest.size > 1;
const suiteName = name => name === "fixture" ? "Retry policy" : name;
const visibleCycle = () => cycles[Number(selectedCycle.value)];
const tabs = document.querySelectorAll("nav button");
const labels = {
  confirmed: "Reproduced twice", intermittent: "Intermittent", blocked: "Baseline failed",
  passed: "Passed", verified: "Verified", failed: "Failed", "needs-review": "Manual review",
  "no-candidate": "No candidate", candidate: "Candidate", rejected: "Rejected by guardrails",
  merged: "On staging", pending: "Gate pending", held: "Held by gate", closed: "Pull request closed",
  unconfigured: "No pull request", skipped: "Not sent", "stale-base": "Base changed", error: "Gate error",
  abandoned: "Abandoned", succeeded: "Finished", timed_out: "Timed out", cancelled: "Cancelled"
};
const readyGates = new Set(["merged", "passed", "unconfigured"]);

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
  addReverseOrder(detail, pair);
  if (pair.seed !== undefined) detail.append(element("p", "Vitest shuffle seed " + pair.seed));
  if (witness) {
    detail.append(element("p", "Both tests passed alone. The second failed twice in this order."));
    const evidence = element("pre", "");
    for (const field of ["expected", "observed"]) {
      const value = witness[field];
      const display = typeof value === "string" ? value : JSON.stringify(value ?? "Unavailable");
      evidence.append(element("span", field + "  " + display));
    }
    if (witness.test) detail.append(element("p", witness.test));
    const current = visibleCycle();
    const action = element("button", current.patch ? "Review patch →" : "Review decision →");
    action.onclick = openDecision;
    detail.append(evidence, action);
    if (byId("original").getAttribute("aria-pressed") === "true") addReplay(detail, current.replayPath, pair.order);
  } else {
    const explanation = {
      passed: "Both tests passed in this order.",
      blocked: "At least one test did not reliably pass alone. Investigate the baseline first.",
      intermittent: "The failure signature changed between attempts. More evidence is needed."
    };
    detail.append(element("p", explanation[pair.status]));
  }
}

function addReplay(detail, replayPath, order) {
  if (!replayPath || !order.every(name => /^\w[\w.-]*$/.test(name))) return;
  const command = "npm run replay -- --fixture " + replayPath + " " + order.join(" ");
  const block = element("details", "", "replay");
  const copy = element("button", "Copy command");
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(command);
      copy.textContent = "Copied";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(block.querySelector("pre"));
      const selection = globalThis.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      copy.textContent = "Selected · use Ctrl/Cmd+C";
    }
  };
  block.append(element("summary", "Reproduce this pair"), element("pre", command), copy);
  detail.append(block);
}

function addReverseOrder(detail, pair) {
  const [first, second] = pair.order;
  const result = byId("candidate").getAttribute("aria-pressed") === "true"
    ? visibleCycle().verification : visibleCycle().scan;
  const reverse = result.orders.find(({ order }) => order[0] === second && order[1] === first);
  const flip = element("button", "⇄  Reverse order · " + labels[reverse.status], "flip");
  flip.title = reverse.order.join(" → ");
  flip.onclick = () => {
    selectedOrder = reverse.order;
    renderMatrix(result, result === visibleCycle().verification);
    detail.querySelector(".flip").focus({ preventScroll: true });
  };
  detail.append(flip);
}

const symbols = { passed: "✓", confirmed: "×", intermittent: "?", blocked: "–" };

function matrixCell(scan, first, second) {
  const pair = scan.orders.find(({ order }) => order[0] === first && order[1] === second);
  const witness = scan.witnesses.find((item) => item.predecessor === first && item.victim === second);
  const button = element("button", symbols[pair.status], pair.status);
  button.setAttribute("aria-label", first + " then " + second + ", " + labels[pair.status]);
  button.onclick = () => showPair(pair, witness, button);
  return { pair, witness, button };
}

function renderMatrix(scan, after = false) {
  byId("original").setAttribute("aria-pressed", String(!after));
  byId("candidate").setAttribute("aria-pressed", String(after));
  const table = byId("matrix");
  table.replaceChildren();
  const header = table.insertRow();
  header.append(element("th", "First ↓"));
  for (const name of scan.cases) header.append(element("th", name));
  const choices = [];
  for (const first of scan.cases) {
    const row = table.insertRow();
    row.append(element("th", first));
    for (const second of scan.cases) {
      const cell = row.insertCell();
      if (first === second) {
        cell.textContent = "—";
      } else {
        const entry = matrixCell(scan, first, second);
        choices.push(entry);
        cell.append(entry.button);
      }
    }
  }
  const isSelected = ({ pair }) => selectedOrder?.[0] === pair.order[0] && selectedOrder[1] === pair.order[1];
  const choice = choices.find(isSelected) ?? choices.find(entry => entry.witness) ?? choices[0];
  showPair(choice.pair, choice.witness, choice.button);
  byId("other").textContent = scan.persistentFailures.length
    ? "Also failing alone: " + scan.persistentFailures.join(", ") : "";
}

function renderPatch(cycle) {
  const { patch, verification, gate } = cycle;
  const section = byId("repair");
  section.replaceChildren(element("span", labels[verification.status] ?? verification.status, "pill " + verification.status),
    element("h2", patch ? "Tirion's fix" : "Repair decision"));
  renderTirion(section, cycle);
  const hold = gate ? renderPullRequest(section, gate) : renderGate(section, verification.gate);
  renderDiff(section, verification, patch, hold);
}

function link(text, href) {
  const anchor = element("a", text);
  if (/^https?:\/\//.test(href ?? "")) anchor.href = href;
  anchor.target = "_blank";
  anchor.rel = "noreferrer";
  return anchor;
}

function renderTirion(section, { fix, attempts }) {
  if (!fix) return;
  if (!fix.requested) {
    section.append(element("p", "Tirion was not asked. " + (fix.reason ?? "")));
    return;
  }
  const list = element("ol", "", "attempts");
  for (const item of attempts ?? []) {
    const parts = ["Attempt " + item.attempt, item.trigger, labels[item.status] ?? item.status];
    if (item.durationMs !== undefined) parts.push(Math.round(item.durationMs / 1000) + " s");
    if (item.session) parts.push(item.session);
    list.append(element("li", parts.join(" · ")));
  }
  if (fix.reusedFrom) section.append(element("p", "Same failure as scan " + fix.reusedFrom + ". Flake Watch reused that fix instead of asking Tirion again."));
  const tirion = fix.tirion ?? {};
  const facts = ["Tirion", tirion.model, tirion.session].filter(Boolean).join(" · ");
  section.append(element("h3", facts), list);
  const tools = (tirion.toolCalls ?? []).map(call => call.name + (call.paths?.length ? " " + call.paths.join(", ") : ""));
  if (tools.length) section.append(element("p", "Tools used · " + tools.join(" · "), "muted"));
  if (tirion.finalText) section.append(element("blockquote", tirion.finalText));
  const refutation = fix.handoff?.refutation;
  if (refutation) section.append(element("p", "Sent back by " + refutation.role + " · " + refutation.reason, "handoff"));
  if (fix.status === "rejected") section.append(element("p", fix.reason, "failed"));
}

function renderPullRequest(section, gate) {
  const line = element("p", "");
  line.append(element("span", labels[gate.status] ?? gate.status, "badge " + gate.status));
  if (gate.pr) line.append(" ", link("Pull request #" + gate.pr.number, gate.pr.url));
  if (gate.check?.url) line.append(" ", link("SonarQube check", gate.check.url));
  section.append(element("h3", "Pull request and SonarQube gate"), line);
  for (const round of gate.rounds ?? []) {
    const parts = [];
    if (round.findings) parts.push("Tirion repair attempt " + round.repairAttempt, labels[round.repairStatus] ?? round.repairStatus);
    if (round.head) parts.push("Commit " + round.head.slice(0, 8), "SonarQube " + (round.verdict?.status ?? "not checked"));
    section.append(element("p", parts.join(" · "), "muted"));
  }
  if (gate.reason) section.append(element("p", gate.reason));
  const hold = !readyGates.has(gate.status);
  if (hold) section.append(element("p", "Download paused until SonarQube passes this fix."));
  return hold;
}

function renderGate(section, gate) {
  const hold = gate?.project && gate.status !== "OK";
  let gateNote = "SonarQube on the default branch is unconfigured.";
  if (gate?.revision) gateNote = "SonarQube · " + gate.revision.slice(0, 8) + " · " + gate.source + " · " + gate.status;
  else if (gate?.project) gateNote = "SonarQube on the default branch · " + gate.status;
  section.append(element("p", gateNote));
  for (const metric of gate?.failures ?? []) {
    section.append(element("p", metric.metricKey + " · " + metric.actualValue, "failed"));
  }
  if (gate?.project) {
    const dashboard = element("a", "Open SonarQube");
    dashboard.href = "https://sonarcloud.io/project/overview?id=" + encodeURIComponent(gate.project);
    dashboard.target = "_blank";
    dashboard.rel = "noreferrer";
    section.append(dashboard);
  }
  if (hold) section.append(element("p", "Download paused until the project quality gate passes."));
  return hold;
}

function diffStyle(line) {
  if (line.startsWith("+")) return "added";
  return line.startsWith("-") ? "removed" : "";
}

function renderDiff(section, verification, patch, hold) {
  if (!patch) {
    section.append(element("p", verification.reason ?? "No patch was applied. Review the evidence in Test orders."));
    return;
  }
  const diff = element("pre", "");
  for (const line of patch.split("\n")) {
    diff.append(element("span", line, diffStyle(line)));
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
  const caution = unstable ? " Some results need investigation." : "";
  byId("summary").textContent = verified
    ? "All " + scan.pairsChecked + " orders passed on the patched copy. Your source is unchanged."
    : failures + caution;
  byId("category").textContent = (scan.runner ?? "adapter") + "  /  " + (labels[verification.status] ?? verification.status);
  const quiet = unstable ? "Investigate unstable tests first" : "No confirmed order dependency";
  byId("cause").textContent = example ? example.predecessor + " → " + example.victim : quiet;
  const site = scan.diagnosis?.site;
  byId("location").textContent = site ? site.filename + " · line " + site.line + "   /   " + (site.statement ?? site.kind) : "";
  const target = patch?.match(/^-\s*return Object\.assign\(([\w$]+),/m)?.[1];
  byId("reason").textContent = scan.diagnosis?.reason ?? (target
    ? "Object.assign writes into " + target + ". The proposed change copies it before applying overrides."
    : verification.reason ?? "Review the individual results in the matrix below.");
  const action = byId("action");
  action.textContent = patch ? "Review patch →" : "View decision →";
  action.onclick = openDecision;
}

function renderCycle() {
  const cycle = visibleCycle();
  const { scan, verification, note } = cycle;
  const first = scan.witnesses[0];
  selectedOrder = first && [first.predecessor, first.victim];
  renderFinding(cycle);
  if (multiple) {
    const shown = scan.suite;
    byId("category").textContent = suiteName(shown) + "  /  " + labels[verification.status];
    for (const button of byId("suites").children) {
      button.setAttribute("aria-pressed", String(button.dataset.suite === shown));
    }
    byId("headline").textContent = "Morning report";
    const snapshots = [...latest.values()].map(index => cycles[index]);
    const count = snapshots.reduce((sum, entry) => sum + entry.scan.witnesses.length, 0);
    const fixed = snapshots.filter(entry => entry.verification.status === "verified").length;
    byId("summary").textContent = count + (count === 1 ? " failing order" : " failing orders") + " across " + latest.size + " suites · " +
      fixed + " verified " + (fixed === 1 ? "patch" : "patches");
  }
  byId("note").textContent = note;
  byId("agentNote").hidden = !cycle.agentNote;
  byId("agentNote").textContent = cycle.agentNote ? "Handoff agent's draft · " + cycle.agentNote : "";
  byId("compare").hidden = !verification.orders;
  byId("original").onclick = () => renderMatrix(scan);
  byId("candidate").onclick = () => renderMatrix(verification, true);
  renderMatrix(scan);
  renderPatch(cycle);
}

function renderPortfolio() {
  if (!multiple) return;
  byId("portfolio").hidden = false;
  byId("scope").textContent = "Latest scan per suite";
  for (const [name, index] of latest) {
    const { scan, verification } = cycles[index];
    const button = element("button", "", "suite");
    button.dataset.suite = name;
    const row = element("span", "", "bar");
    row.append(element("strong", suiteName(name)), element("span", labels[verification.status], "badge " + verification.status));
    const track = element("span", "", "track");
    track.setAttribute("aria-hidden", "true");
    for (const pair of scan.orders.slice(0, 48)) track.append(element("span", "", pair.status));
    if (scan.orders.length > 48) track.hidden = true;
    const count = scan.witnesses.length;
    const result = verification.status === "verified" ? " → 0" : "";
    button.append(row, track, element("span", count + result + " failing · " + scan.pairsChecked + " orders", "counts"));
    button.onclick = () => {
      selectedCycle.value = String(index);
      renderCycle();
      selectTab("orders");
    };
    byId("suites").append(button);
  }
}

function addRecording() {
  const audio = document.querySelector("#briefing audio");
  const listen = byId("listen");
  const transcript = byId("transcript");
  audio.src = "data:audio/mpeg;base64," + report.recording.mp3;
  transcript.textContent = report.recording.text;
  const reveal = byId("read");
  reveal.hidden = false;
  reveal.onclick = () => {
    transcript.hidden = !transcript.hidden;
    reveal.setAttribute("aria-expanded", String(!transcript.hidden));
  };
  listen.hidden = false;
  listen.onclick = async () => {
    if (!audio.paused) {
      audio.pause();
      return;
    }
    transcript.hidden = false;
    reveal.setAttribute("aria-expanded", "true");
    try {
      await audio.play();
    } catch {
      listen.textContent = "Audio unavailable";
      listen.disabled = true;
    }
  };
  audio.onplaying = () => { listen.textContent = "Pause"; };
  audio.onpause = () => { listen.textContent = "Listen"; };
}

function isHeld({ verification, gate }) {
  if (gate) return verification.status === "verified" && !readyGates.has(gate.status);
  return Boolean(verification.gate?.project) && verification.gate.status !== "OK";
}

function decisionRow(index) {
  const { scan, verification, note, gate } = cycles[index];
  const held = isHeld(cycles[index]);
  const heldMessage = gate ? gate.reason ?? "Held until SonarQube passes." : "Download held by the project gate.";
  const message = held ? heldMessage : verification.reason ?? note;
  const button = element("button", "", "decision");
  const name = suiteName(scan.suite ?? report.id);
  const badge = held ? "needs-review" : verification.status;
  button.append(element("strong", name), element("span", message),
    element("span", labels[badge] ?? badge, "badge " + badge), element("b", "Scan " + (index + 1) + " →"));
  button.onclick = () => {
    selectedCycle.value = String(index);
    renderCycle();
    openDecision();
    document.querySelector('[data-view="repair"]').focus({ preventScroll: true });
  };
  return button;
}

function renderBriefing() {
  const queue = new Map();
  cycles.forEach(({ scan, verification, patch, gate }, i) => {
    if (verification.status === "no-candidate") return;
    const key = [scan.suite, verification.status, gate?.status ?? verification.gate?.status, patch, verification.reason];
    queue.set(JSON.stringify(key), i);
  });
  if (!queue.size) return;
  byId("briefing").hidden = false;
  const { orders, retests, holds, tirionRuns, pullRequests, merged } = report.counts;
  byId("queueTitle").textContent = "Review queue · " + queue.size + (queue.size === 1 ? " decision" : " decisions");
  const overview = [
    orders + " orders checked", retests + " patched retests passed",
    holds + (holds === 1 ? " scan held for review" : " scans held for review")
  ];
  const plural = (number, one, many) => number + " " + (number === 1 ? one : many);
  if (tirionRuns) {
    overview.push(plural(tirionRuns, "Tirion run", "Tirion runs"), plural(pullRequests, "pull request", "pull requests"), merged + " on staging");
  }
  byId("overview").textContent = overview.join("  ·  ");
  const panel = byId("decisions");
  const toggle = byId("inbox");
  for (const index of queue.values()) panel.append(decisionRow(index));
  toggle.onclick = () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute("aria-expanded", String(!panel.hidden));
    toggle.textContent = panel.hidden ? "Show decisions ↓" : "Hide decisions ↑";
  };
  if (report.recording) addRecording();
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
  if (report.counts.tirionRuns) {
    metrics.push(["Tirion runs", report.counts.tirionRuns], ["Pull requests", report.counts.pullRequests], ["On staging", report.counts.merged]);
  }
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
    const name = multiple ? " · " + suiteName(cycles[index].scan.suite) : "";
    selectedCycle.add(new Option("Scan " + (index + 1) + name, String(index)));
  }
  renderBriefing();
  renderPortfolio();
  if (multiple) selectedCycle.value = String(latest.values().next().value);
  selectedCycle.onchange = renderCycle;
  renderCycle();
  selectTab("orders");
}

initialize();
