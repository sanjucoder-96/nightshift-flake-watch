import { setTimeout as delay } from "node:timers/promises";
import { readQualityGate } from "../src/quality.mjs";

const key = process.env.SONAR_PROJECT_KEY;
const revision = process.env.GITHUB_SHA;
if (!key || !revision) throw new Error("Set SONAR_PROJECT_KEY and GITHUB_SHA.");

const url = new URL("https://sonarcloud.io/api/project_analyses/search");
url.searchParams.set("project", key);
url.searchParams.set("ps", "1");
console.log("Project dashboard https://sonarcloud.io/dashboard?id=" + encodeURIComponent(key));

async function latestRevision() {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) {
    throw new Error("Unable to read SonarQube analyses, HTTP " + response.status +
      ". Check public project access, the project key and automatic analysis.");
  }
  return (await response.json()).analyses[0]?.revision;
}

for (let attempt = 1; attempt <= 15; attempt++) {
  const latest = await latestRevision();
  if (latest === revision) {
    const gate = await readQualityGate(key);
    if (await latestRevision() !== revision) throw new Error("Another revision was analyzed during the check.");
    console.log(JSON.stringify(gate));
    if (gate.status !== "OK") throw new Error("SonarQube gate status: " + gate.status);
    break;
  }
  console.log("Awaiting analysis of " + revision + ". Latest: " + (latest ?? "none"));
  if (attempt === 15) throw new Error("No matching analysis within the polling window.");
  await delay(20000);
}
