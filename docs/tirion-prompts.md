# Build the next three changes in Tirion

The Night Shift rules say: "Tirion has to be the main tool you build with." The judges give the top "work together" score when "every code change goes through Tirion and nothing merges until SonarQube passes."

Claude wrote v0.2 and v0.2.1, and the README says so. Build the next three changes in Tirion yourself, each through a pull request that merges only after SonarQube passes. Keep a record of each session. Don't write these changes by hand or with another AI tool, and never edit an exported session.

| Prompt | Branch | What it adds for the score |
| --- | --- | --- |
| [A](#prompt-a-sonarqubes-open-issues-go-into-tirions-fix-prompt) | `tirion/sonar-context` | Agents read SonarQube results before they write a fix, not only after a failed gate |
| [B](#prompt-b-a-morning-report-anyone-can-open) | `tirion/morning-digest` | Best Morning Report bonus: a short digest and a public page |
| [C](#prompt-c-a-preflight-check-before-the-night) | `tirion/preflight` | "Would a real team leave this running?" A team checks the setup before leaving a job overnight |

## Once, before the first prompt

1. **Merge v0.2.1 first.** It contains v0.2. See [step 1 of the run guide](run-guide.md#1-put-v021-on-main-through-a-pull-request).
2. **Use the strongest model you have in Tirion.** `tirion providers` lists the models Tirion knows, and `tirion auth` signs in to a provider. A small local model can write a one-line night fix. These prompts change several files.
3. **Connect Vortex, Tirion's SonarQube connection.** In a Tirion session, type `/config vortex`, choose SonarQube Cloud and pick the Flake Watch project. When a task finishes, Vortex analyzes the files that changed. Once Vortex is set up, it sends full file contents to SonarQube without asking. That is fine for this public repository.
4. **On Linux, install bubblewrap** (`sudo apt install bubblewrap`), so Tirion can run `npm test` itself.
5. **Start a screen recording before each session.** The demo needs about 20 seconds of real Tirion work. One recording per prompt is enough.

## For each prompt

```sh
git switch main && git pull
git switch -c tirion/<branch>
tirion
```

Check that Tirion shows **Build** mode and **Workspace** access. Shift+Tab changes the mode, and Ctrl+X then Tab changes the access. Paste the prompt.

- **If Tirion gets stuck,** paste the numbered items one at a time.
- **If Tirion cannot run commands,** run `npm test` yourself and paste the failures back.

When `npm test` passes:

```sh
git add -A
git commit -m "<what changed> (built in Tirion)"
git push -u origin tirion/<branch>
```

Open the pull request on GitHub. Wait for two checks: **Checks** and **SonarCloud Code Analysis**.

If SonarQube fails the gate, paste its findings into the same Tirion session:

> SonarQube failed the quality gate on this pull request with these findings: (paste). Fix them without changing behaviour, then run npm test.

Commit and push again. This is the "SonarQube issues are found and fixed" part of the score.

Merge only when both checks pass. Never change or weaken the quality gate: the rules forbid it.

Then export the session from the repository folder:

```sh
tirion sessions list
tirion sessions export <session id> --html --output docs/tirion-sessions/<branch>.html
```

The export is redacted. Still read it before you commit it, and check that it holds no token, email address or private path. After all three prompts, commit the exports in one small pull request through the same gate. The exports are your proof that Tirion built these changes.

## Prompt A: SonarQube's open issues go into Tirion's fix prompt

Branch `tirion/sonar-context`. Copy everything in the box:

```text
Read README.md, src/fixer.mjs, src/quality.mjs, src/gatekeeper.mjs and test/quality.test.mjs first.

Goal: before Tirion writes a fix during a night shift, tell it which SonarQube issues are already open in the files of the suite it is fixing, so the fix does not add more of the same.

1. In src/quality.mjs, add and export
   async function openIssues(base, project, branch, prefix, request = fetch)
   It calls SonarQube's /api/issues/search through the existing sonarJson helper with componentKeys = project, branch, resolved = false and ps = 100. Keep only issues whose file path (the component value after project + ":") starts with prefix. Return at most 5 items shaped { path, line, rule, severity, message }, most severe first: BLOCKER, CRITICAL, MAJOR, MINOR, INFO. Return [] when SonarQube does not answer.
2. In src/fixer.mjs, give buildFixPrompt an optional sonarIssues array. When it has items, add this section after the static analysis lead:
   "SonarQube already reports these open issues in this suite's files. Do not add more of the same kind:"
   followed by one line per issue with its path, line, rule and message.
3. In tirionAttempt in src/fixer.mjs, fetch the issues only when SONAR_PROJECT_KEY is set. Read the same variables gateSettings in src/gatekeeper.mjs reads: SONAR_PROJECT_KEY, FLAKE_WATCH_SONAR_API (default https://sonarcloud.io) and FLAKE_WATCH_PR_BASE (default main). Do not import src/gatekeeper.mjs into src/fixer.mjs, because gatekeeper.mjs already imports fixer.mjs. Use sourcePrefix(fixture) as the prefix. Save the issues in the attempt record as sonarIssues. A SonarQube error or timeout must never stop a fix.
4. Tests. In test/quality.test.mjs, cover the prefix filter, the severity order, the limit of 5 and an empty answer, with a fake request function. In test/fixer.test.mjs, cover the new prompt section, and its absence when there are no issues.

Rules:
- Node.js 22, ES modules, no TypeScript, no build step. Add no dependencies.
- Keep every existing test passing. Write tests with node:test and node:assert/strict. Tests must not use the network or real programs: pass fakes in.
- Do not edit anything under runs/, fixture/, examples/ or benchmarks/, or under docs/ unless this task names the file.
- Keep functions small. SonarQube flags cognitive complexity over 15, nested ternaries and duplicated blocks.
- Never print or log a token.
- When you finish, run npm test and show me the summary lines.
```

To check it:

- `npm test` passes, including the new tests.
- In a smoke shift with `SONAR_PROJECT_KEY` set, `runs/<id>/cycle-1/tirion-a1.prompt.md` has the new section if SonarQube has open issues in that suite's files.

## Prompt B: a morning report anyone can open

Branch `tirion/morning-digest`. The bonus judges want reports that are "clear, useful, honest about failures, and fun to read", and they say "Keep it short and honest." Copy everything in the box:

```text
Read README.md, src/report.mjs, src/morning-counts.mjs, scripts/status.mjs and test/report.test.mjs first. Open runs/cross-suite/morning-report.md to see a finished report.

Goal: after a night shift, one command makes the morning report easy to share: a short digest for a Discord message, and a page on GitHub Pages.

1. Add scripts/publish-report.mjs. Running node scripts/publish-report.mjs <run-id> [--url <address of the published page>] does this:
   - It accepts only run IDs that match /^[\w-]+$/. It stops with a clear message when runs/<run-id>/report.html or runs/<run-id>/morning-report.md is missing.
   - It copies runs/<run-id>/report.html to docs/nights/<run-id>/index.html, and the lines under "## Overnight" in morning-report.md to docs/nights/<run-id>/overnight.md. Reports made by v0.1 have no "## Overnight" section: then write one line that says so instead of failing.
   - It writes docs/nights/index.html: one plain page that lists every night in docs/nights, newest first, each with its run ID, a link to its report and its overnight.md lines. Escape every value you put into HTML.
   - It prints a digest of at most 8 lines: the run ID, the Overnight lines, how many failures are listed under "## Needs you", and the --url address when one is given.
   - When the FLAKE_WATCH_DIGEST_WEBHOOK environment variable is set, it posts the digest as {"content": digest} to that address (Discord webhooks accept this) and says whether it was accepted. It never prints the webhook address.
2. Export these steps as functions that take their folders and a fetch function, so tests can use a temporary folder and a fake fetch.
3. Add "publish:report": "node scripts/publish-report.mjs" to the scripts in package.json.
4. Add test/publish-report.test.mjs: the copy and the index, HTML escaping, the 8-line limit of the digest, a rejected run ID, the webhook call with a fake fetch, and that the webhook address never appears in the output.
5. In README.md, under "Inspect a run", add the command npm run publish:report -- <run-id> --url https://<owner>.github.io/<repo>/nights/<run-id>/ and say that GitHub Pages must be set to deploy from the main branch, /docs folder.

Rules:
- Node.js 22, ES modules, no TypeScript, no build step. Add no dependencies.
- Keep every existing test passing. Write tests with node:test and node:assert/strict. Tests must not use the network or real programs: pass fakes in.
- Do not edit anything under runs/, fixture/, examples/ or benchmarks/, or under docs/ unless this task names the file.
- Keep functions small. SonarQube flags cognitive complexity over 15, nested ternaries and duplicated blocks.
- Never print or log a token or a webhook address.
- When you finish, run npm test and show me the summary lines.
```

To check it:

- `npm test` passes.
- `npm run publish:report -- smoke-v02` (the smoke shift from [step 3 of the run guide](run-guide.md#3-check-everything-before-the-night)) writes `docs/nights/smoke-v02/` and `docs/nights/index.html`, and prints the digest. Don't commit that output. Delete it, and publish only the real night.
- After the six-hour night, turn on GitHub Pages: **Settings → Pages → Deploy from a branch → main → /docs**. Then publish the real night and put its link in the README and in your submission.

## Prompt C: a preflight check before the night

Branch `tirion/preflight`. Copy everything in the box:

```text
Read README.md, docs/run-guide.md, .env.example, src/fixer.mjs (tirionSettings), src/gatekeeper.mjs (gateSettings) and src/github.mjs first.

Goal: npm run preflight says, before a six-hour night, whether everything the night needs is ready. It changes nothing.

1. Add scripts/preflight.mjs. It runs these checks and prints one line per check: PASS, WARN or FAIL, the check's name and one sentence.
   - Node.js is 22.18 or later. Otherwise FAIL.
   - git answers git --version. Otherwise FAIL.
   - The Tirion CLI at tirionSettings().bin answers --version within 10 seconds. Print the version. Otherwise FAIL.
   - The Omega agents' model server answers GET {NIGHTSHIFT_MODEL_URL}/models within 5 seconds. Otherwise FAIL.
   - On Linux, bwrap is installed. Otherwise WARN that Tirion cannot run commands and that Flake Watch still runs the tests.
   - When any TIRION_VORTEX_ variable is set, tirion vortex status --json exits with 0. Otherwise WARN.
   - When gateSettings() gives a reason why pull requests are off, WARN with that reason and skip the four checks below.
   - GET {gateSettings().api}/repos/{repo} with the token answers 200. Otherwise FAIL, and say whether the token was refused (401) or the repository was not found or not shared with the token (404).
   - The base branch exists: GET /repos/{repo}/branches/{base} answers 200. Otherwise FAIL.
   - FLAKE_WATCH_REPO_ROOT is a Git clone whose origin URL names the same owner/name. Otherwise FAIL.
   - SonarQube answers {gateSettings().sonarApi}/api/qualitygates/project_status?projectKey={project} with 200. Otherwise FAIL.
2. Exit with code 1 when any check failed, and 0 otherwise. Never print a token, also not inside an error message.
3. Write each check as an exported function that takes its inputs (the environment, a fetch function and a function that runs a command), so tests need no network and no real programs. Give every network call a timeout.
4. Add "preflight": "node scripts/preflight.mjs" to the scripts in package.json.
5. Add test/preflight.test.mjs: a PASS and a FAIL for each check, the exit code, and that the token never appears in the output.
6. In README.md, in "Set up a night shift", add npm run preflight as the step before "Run". In docs/run-guide.md, add it before the smoke shift in step 3.

Rules:
- Node.js 22, ES modules, no TypeScript, no build step. Add no dependencies.
- Keep every existing test passing. Write tests with node:test and node:assert/strict. Tests must not use the network or real programs: pass fakes in.
- Do not edit anything under runs/, fixture/, examples/ or benchmarks/, or under docs/ unless this task names the file.
- Keep functions small. SonarQube flags cognitive complexity over 15, nested ternaries and duplicated blocks.
- Never print or log a token.
- When you finish, run npm test and show me the summary lines.
```

To check it:

- `npm test` passes.
- `npm run preflight` with your real settings prints PASS for every line you need, before the smoke shift and again before the night.

## After the three prompts

In the last Tirion session, ask Tirion to update the README: "In README.md under Build tools, add that Tirion built the sonar-context, morning-digest and preflight changes, and link docs/tirion-sessions/." Send that change through the same pull request gate.
