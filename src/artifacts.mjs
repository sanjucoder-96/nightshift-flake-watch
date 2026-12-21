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

const heartbeatMs = () => Math.max(1, Number(process.env.FLAKE_WATCH_HEARTBEAT_SECONDS || 120)) * 1000;

// A long wait logs a heartbeat, so the run log shows the worker was alive the whole time.
export function heartbeat(file, event, details = {}, everyMs = heartbeatMs()) {
  const started = Date.now();
  const timer = setInterval(() => {
    logEvent(file, event, { ...details, elapsedSeconds: Math.round((Date.now() - started) / 1000) });
  }, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
