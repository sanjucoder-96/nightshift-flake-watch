import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

export function writeAtomic(file, content) {
  const temporary = file + ".tmp";
  writeFileSync(temporary, content, "utf8");
  renameSync(temporary, file);
}

export function readJson(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

export function logEvent(file, event, details = {}) {
  const record = JSON.stringify({ timestamp: new Date().toISOString(), event, ...details });
  appendFileSync(file, record + "\n");
  console.log(record);
}
