// Bind the ordered file list and its exact text to the review and the test run.
// Keep only a digest in the evidence. The gate sends the same strings it checked.
import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function candidateSnapshot(workspace, names) {
  const entries = names.map(name => {
    const path = join(workspace, name);
    if (!lstatSync(path).isFile()) throw new Error("Expected a regular candidate file.");
    const content = readFileSync(path);
    if (!isUtf8(content)) throw new Error("Expected UTF-8 candidate text.");
    return [name, content.toString("utf8")];
  });
  const digest = createHash("sha256").update(JSON.stringify(entries)).digest("hex");
  return { entries, digest };
}

export function reviewedSnapshot(directory, fix) {
  if (!fix.digest) return null;
  try {
    const snapshot = candidateSnapshot(join(directory, fix.workspace), fix.files);
    return snapshot.digest === fix.digest ? snapshot : null;
  } catch {
    return null;
  }
}
