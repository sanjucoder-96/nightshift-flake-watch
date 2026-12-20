import { parseArgs } from "node:util";
import { realpathSync } from "node:fs";
import { basename, resolve, sep } from "node:path";
import { runScan } from "./local-report.mjs";
import { diagnose } from "../src/diagnosis.mjs";
import { probe } from "../src/probe.mjs";
import { selectSuites } from "../src/rotation.mjs";

const { values } = parseArgs({ options: { fixture: { type: "string", multiple: true } } });
const root = realpathSync(process.cwd());
const suites = selectSuites(values.fixture, null, resolve("fixture")).map(suite => realpathSync(suite));
if (suites.some(suite => !suite.startsWith(root + sep))) throw new Error("Select a suite inside the project directory");
runScan(suites.map(path => ({
  name: basename(path),
  path,
  probe() {
    const scan = probe(path);
    scan.diagnosis = diagnose(path, scan);
    return scan;
  }
})));
