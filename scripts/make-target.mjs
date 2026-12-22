// Make a separate repository for the night shift to watch. Flake Watch's own tests expect the example
// bugs to stay in this repository, so its pull requests belong in a copy that is free to change.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const suites = ["fixture", "examples/semver", "examples/dayjs", "examples/slugify"];

export function makeTarget(directory) {
  const target = resolve(directory);
  if (existsSync(target) && readdirSync(target).length) throw new Error(target + " is not empty. Choose a new folder.");
  mkdirSync(target, { recursive: true });
  for (const suite of suites) cpSync(join(root, suite), join(target, suite), { recursive: true });
  const project = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const manifest = {
    name: "flake-watch-night-target", version: "1.0.0", private: true, type: "module",
    description: "Test suites with real order-dependent failures for Flake Watch's night shift.",
    dependencies: project.devDependencies
  };
  writeFileSync(join(target, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  writeFileSync(join(target, ".gitignore"), "node_modules/\n");
  cpSync(join(root, "LICENSE"), join(target, "LICENSE"));
  writeFileSync(join(target, "README.md"), [
    "# Flake Watch night target", "",
    "Four small test suites with real test-order bugs: a retry policy that mutates its defaults, a release list sorted in place, a global Day.js locale and slugify's process-wide character map.", "",
    "[Flake Watch](https://github.com/sanjucoder-96/nightshift-flake-watch) watches this repository overnight. Tirion writes each fix, Flake Watch runs every test order on a copy, and each fix arrives as a pull request. A fix is merged into `night-shift/staging` only after SonarQube's quality gate passes on its pull request. Nothing is merged into `main` automatically.", ""
  ].join("\n"));
  return { target, suites: suites.map(suite => join(target, suite)) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [directory] = process.argv.slice(2);
  if (!directory) throw new Error("Usage: npm run make:target -- ../flake-watch-night-target");
  const { target, suites: paths } = makeTarget(directory);
  console.log("Created " + target);
  console.log("Next: cd " + target + " && npm install && git init -b main && git add . && git commit -m \"Night target\"");
  console.log("Then push it to a new public GitHub repository, import it in SonarQube Cloud and run the shift with:");
  console.log("FLAKE_WATCH_REPO_ROOT=" + target + " npm run shift -- --id night-v02 " + paths.map(path => "--fixture " + path).join(" "));
}
