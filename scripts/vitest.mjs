import { parseArgs } from "node:util";
import { collectTests, probeVitest } from "../src/vitest.mjs";
import { runScan } from "./local-report.mjs";

const { values, positionals } = parseArgs({
  options: {
    project: { type: "string", default: "." },
    help: { type: "boolean", short: "h" }
  },
  allowPositionals: true
});

if (values.help) {
  console.log(`npm run vitest -- --project DIR FILE ["first test" "second test"]

Use a trusted project with Vitest 4 installed. FILE is relative to DIR.
Keep the project and Vitest inside the parent of the Flake Watch checkout,
or set FLAKE_WATCH_WORKSPACE to your trusted project directory.
Omit both names to list tests. Each name can be a unique part of the title.
Choose two sequential tests in one file. The scan checks both orders.`);
} else {
  const [filename, ...selectors] = positionals;
  if (!filename) throw new Error("Specify a test file. Run npm run vitest -- --help for usage.");
  const suite = collectTests(values.project, filename);
  if (!selectors.length) {
    console.log(suite.names.join("\n"));
  } else {
    runScan([{
      name: suite.local,
      probe: () => probeVitest(suite, selectors)
    }]);
  }
}
