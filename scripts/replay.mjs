import { realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { replay } from "../src/probe.mjs";

const { values, positionals } = parseArgs({
  options: { fixture: { type: "string", default: "fixture" } },
  allowPositionals: true
});
const root = realpathSync(process.cwd());
const directory = realpathSync(resolve(root, values.fixture));
if (!directory.startsWith(root + sep)) throw new Error("Choose a suite inside the project directory");
if (positionals.length !== 2) throw new Error("Supply the first and second test names");
const result = replay(directory, ...positionals);
console.log(JSON.stringify(result, null, 2));
