import { isDeepStrictEqual } from "node:util";
import { byVersion, lastPublished, publishedFirst, countReleases } from "./releases.mjs";

const cases = new Map([
  ["versionOrder", [byVersion, ["1.9.0", "1.10.0", "2.0.0"]]],
  ["latestBackport", [lastPublished, "1.10.0"]],
  ["firstPublished", [publishedFirst, "2.0.0"]],
  ["count", [countReleases, 3]]
]);

for (const name of process.argv.slice(2)) {
  const [run, expected] = cases.get(name);
  const actual = run();
  console.log(JSON.stringify({ name, passed: isDeepStrictEqual(expected, actual), expected, actual }));
}
