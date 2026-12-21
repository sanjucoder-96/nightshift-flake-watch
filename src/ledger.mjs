// One fix per failure. A failure is the suite's exact content plus its confirmed orders, so a
// repeated scan reuses the earlier fix instead of asking Tirion again. Changed code is a new failure.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { readJson, writeAtomic } from "./artifacts.mjs";

// Retain the original UTF-16 order of persisted keys across machine locales.
function compareKeys(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function suiteDigest(fixture) {
  const hash = createHash("sha256");
  const pending = [fixture];
  const files = [];
  while (pending.length) {
    const current = pending.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const path = join(current, entry.name);
      if (entry.isDirectory()) pending.push(path);
      else if (entry.isFile()) files.push(path);
    }
  }
  for (const file of files.sort(compareKeys)) {
    hash.update(relative(fixture, file) + "\0").update(readFileSync(file)).update("\0");
  }
  return hash.digest("hex");
}

export function failureKey(fixture, scan) {
  const orders = scan.witnesses.map(item => item.predecessor + "\u2192" + item.victim).sort(compareKeys);
  return createHash("sha256").update(JSON.stringify([suiteDigest(fixture), orders])).digest("hex").slice(0, 12);
}

const ledgerFile = runDirectory => join(runDirectory, "fixes.json");

export function ledgerEntry(runDirectory, key) {
  return (readJson(ledgerFile(runDirectory)) ?? {})[key];
}

export function recordOutcome(runDirectory, key, outcome) {
  const ledger = readJson(ledgerFile(runDirectory)) ?? {};
  const earlier = ledger[key];
  const tries = (earlier?.tries ?? 0) + (outcome.reused ? 0 : 1);
  ledger[key] = { ...earlier, ...outcome, tries, reused: undefined };
  writeAtomic(ledgerFile(runDirectory), JSON.stringify(ledger, null, 2));
  return ledger[key];
}

// Reuse a verified fix. Retry Tirion for a failed one, up to the configured number of tries.
export function reusable(entry, maxTries = Number(process.env.FLAKE_WATCH_TRIES_PER_FAILURE || 3)) {
  if (!entry) return false;
  if (entry.verification === "verified" && entry.gate !== "held") return true;
  return entry.tries >= maxTries;
}
