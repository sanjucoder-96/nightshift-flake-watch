import { setTimeout as delay } from "node:timers/promises";
import { readQualityGate } from "../src/quality.mjs";

const key = process.env.SONAR_PROJECT_KEY;
const revision = process.env.GITHUB_SHA;
if (!key || !revision) throw new Error("Set SONAR_PROJECT_KEY and GITHUB_SHA.");

const url = new URL("https://sonarcloud.io/api/project_analyses/search");
url.searchParams.set("project", key);
url.searchParams.set("branch", "main");
url.searchParams.set("ps", "1");
console.log("Project dashboard https://sonarcloud.io/dashboard?id=" + encodeURIComponent(key));

async function latestRevision() {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (response.status === 404) return undefined;
  if (!response.ok) {
    throw new Error("Unable to read SonarQube analyses, HTTP " + response.status +
      ". Check public project access, the project key and automatic analysis.");
  }
  return (await response.json()).analyses[0]?.revision;
}

async function logIssues() {
  const issues = new URL("https://sonarcloud.io/api/issues/search");
  issues.searchParams.set("componentKeys", key);
  issues.searchParams.set("resolved", "false");
  issues.searchParams.set("branch", "main");
  const response = await fetch(issues, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) return console.warn("Cannot read SonarQube issues", response.status);
  for (const issue of (await response.json()).issues) {
    const path = issue.component.slice(key.length + 1);
    console.log(JSON.stringify({ path, line: issue.line, rule: issue.rule, message: issue.message }));
  }
}

for (let attempt = 1; attempt <= 15; attempt++) {
  const latest = await latestRevision();
  if (latest === revision) {
    const gate = await readQualityGate(key);
    if (await latestRevision() !== revision) throw new Error("Another revision was analyzed during the check.");
    console.log(JSON.stringify(gate));
    await logIssues().catch(() => console.warn("Issue diagnostics unavailable"));
    if (gate.status === "OK") break;
    if (gate.status === "ERROR" || attempt === 15) {
      throw new Error("SonarQube gate status: " + gate.status);
    }
  }
  console.log("Awaiting analysis of " + revision + ". Latest: " + (latest ?? "none"));
  if (attempt === 15) throw new Error(
    "No matching main analysis within the polling window. Check the project key, public access, and analysis method."
  );
  await delay(20000);
}
