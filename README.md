# Flake Watch

**Which test ran first?** Flake Watch finds tests that pass alone but fail after another test. Overnight, Tirion writes the fix in a sealed copy of the suite, Flake Watch proves it on every test order, and the fix goes out as a pull request. It is merged into a staging branch only after SonarQube's quality gate passes on that pull request. Nothing is merged into `main` automatically.

[What changed in v0.2.2](CHANGES.md) · [How a night works](#how-a-night-works) · [Judge quick check](#judge-quick-check) · [Set up a night shift](#set-up-a-night-shift) · [Pull the plug](#pull-the-plug) · [v0.1 evidence](#evidence-from-v01-17-to-20-december) · [SonarQube](https://sonarcloud.io/project/overview?id=sanjucoder-96_nightshift-flake-watch)

## How a night works

Every visit to a suite is one Omega workflow with a checkpoint after each step:

1. **Scan** (tool). Every test runs twice alone, then every ordered pair runs in fresh processes. A failure counts only when the same failure happens twice in the same order and both tests pass alone.
2. **Triage** (Omega agent on your local model). Reads the evidence and explains the failure in one or two sentences.
3. **Fix** (Tirion, supervised by Omega). Flake Watch copies the suite into its own folder with its own Git repository, and starts the Tirion CLI there as an Omega subagent: `--access workspace`, `--prompt-permission-mode fail-on-ask`, no subagents, a time limit and a request limit. Tirion gets the evidence, the triage note, a static-analysis lead as a hint, and [six rules](src/fix-rules.md). It never receives a GitHub or SonarQube credential. Guardrails then read Tirion's diff: only edits to existing JavaScript files, at most 3 files and 40 lines, no harness or configuration edits. In test code Tirion may only add lines, such as cleanup: every existing line of every test stays unchanged and in place, and nothing may skip a test, mock code or replace `assert` ([guardrails](src/guardrails.mjs)).
4. **Verify** (tool). Every ordered pair runs again on Tirion's copy. If the edit was rejected or orders still fail, the reason goes back to Tirion once as an Omega verified handoff ([verifier](src/verifier.mjs)).
5. **Gate** (tool). A verified fix is committed to its own branch, `flake-watch/<suite>-<failure key>`, and opened as a pull request into `main`. Flake Watch waits for SonarQube Cloud's analysis of that pull request at that exact commit. A branch analysis does not count. If the gate fails, SonarQube's findings go back to Tirion once, the new commit is verified again on every order, and the gate is checked again. Only a passing gate leads to a merge, and only into `night-shift/staging`. Flake Watch first checks that the pull request still points at the gated commit and changes only the verified files, then merges that commit by its SHA ([gatekeeper](src/gatekeeper.mjs)).
6. **Handoff** (Omega agent). Drafts the morning note. The report shows the measured outcome first and keeps the agent's draft beside it, never in its place.

The same failure seen again later in the night reuses its fix and its settled gate instead of asking Tirion again ([ledger](src/ledger.mjs)). A failure that Tirion could not fix is tried again on a later visit, at most 3 times a night.

The morning report ([example from the tests](#inspect-a-run)) opens with what happened overnight: scans, failing orders, Tirion runs, fixes that passed every order, pull requests, merges into staging and holds. Then one line per failure that needs you, with its pull request and patch.

## Judge quick check

| Claim | How to check it | Where |
| --- | --- | --- |
| Every code change Flake Watch makes is written by Tirion | The only writer in the workflow is the Tirion subagent. The guardrails reject any diff that is not Tirion's edit to an existing file. | [src/fixer.mjs](src/fixer.mjs), [src/guardrails.mjs](src/guardrails.mjs) |
| Nothing merges until SonarQube passes | The gatekeeper merges only after SonarQube Cloud's own check on that pull request, at that exact commit, reports `Quality Gate passed`. It merges that commit by its SHA, and only into `night-shift/staging` | [src/gatekeeper.mjs](src/gatekeeper.mjs), `npm test` (gate tests) |
| Agents read SonarQube results and act | A failed gate sends SonarQube's issues, hotspots and failed conditions back to Tirion as a verified handoff | `test/gatekeeper.test.mjs` |
| Omega supervises Tirion and recovers from crashes | `SubagentSupervisor`, `LocalSandbox`, checkpoints after every step, and a restart that stops the Tirion process a crash left running | `npm run demo:recovery`, [src/fixer.mjs](src/fixer.mjs) |
| Tests | 81 tests, no model or account needed | `npm ci && npm test` |
| The real Tirion CLI works with it | One cycle with the installed Tirion CLI, driven by a scripted model. This checks the plumbing only. | `npm run check:tirion` |

## Try it without a model

```sh
npm ci
npm test
npm run showcase
npm run replay -- --fixture examples/semver versionOrder latestBackport
```

`npm run showcase` scans the four example suites and prints the path to an offline report. `npm run replay` runs two cases alone and in both orders. Neither needs a model, Tirion or an account.

To watch the pull-the-plug drill with stand-ins for Tirion, the model and GitHub, run `node --test test/recovery.test.mjs`. Stand-ins are for tests only. No run made with them is evidence.

## Set up a night shift

You need Node.js 22.18 or later, Git, the [Tirion](https://www.tirioncode.com/) CLI and a model for the two Omega agents. [docs/run-guide.md](docs/run-guide.md) walks through the whole night, including the six-hour run.

1. **Models.** Start a local OpenAI-compatible server for the Omega agents, for example llama.cpp:
   ```sh
   llama-server -m /path/to/model.gguf --host 127.0.0.1 --port 9931 --alias qwen3-4b --ctx-size 16384 --parallel 1 --temp 0.05 --reasoning off
   ```
   Point Tirion's Build role at a model in Tirion's own settings, or in the environment, for example `TIRION_BUILD_PROVIDER_PROFILE=llamacpp TIRION_BUILD_BASE_MODEL=qwen3-4b LLAMACPP_BASE_URL=http://127.0.0.1:9931/v1`. A stronger model writes better fixes. Flake Watch passes Tirion only variables that start with `TIRION_`, known provider variables and names you list in `FLAKE_WATCH_TIRION_ENV`.
2. **Check Tirion.** `npm run check:tirion` runs one cycle with your Tirion CLI and prints `PASS` when Tirion edited the sealed copy and every order passed.
3. **Optional: Tirion's SonarQube context.** Connect Tirion to your SonarQube Cloud project with `tirion vortex setup --cloud eu --organization ORG --project KEY < token.txt` and check it with `tirion vortex status --json`. The `TIRION_VORTEX_*` variables reach the worker.
4. **Optional on Linux: let Tirion run commands.** Without `bubblewrap`, Tirion's shell tool is refused inside the workspace. Tirion can still read and edit files, and Flake Watch runs the tests itself.
5. **A repository for the night.** Flake Watch's own tests need the example bugs to stay in this repository, so let the night shift open its pull requests in a copy: `npm run make:target -- ../flake-watch-night-target`. Push that folder to a new public GitHub repository and import it in SonarQube Cloud (automatic analysis covers pull requests).
6. **Pull requests.** Create a fine-grained GitHub token for that one repository with Contents read and write, Pull requests read and write, and Checks read. Then set:
   ```sh
   export FLAKE_WATCH_GITHUB_REPO=owner/flake-watch-night-target
   export FLAKE_WATCH_GITHUB_TOKEN=...   # never passed to Tirion
   export FLAKE_WATCH_GIT_NAME="Your Git display name"
   export FLAKE_WATCH_GIT_EMAIL=12345+owner@users.noreply.github.com
   export SONAR_PROJECT_KEY=owner_flake-watch-night-target
   export FLAKE_WATCH_REPO_ROOT=../flake-watch-night-target
   ```
   Use your own noreply address from [GitHub email settings](https://github.com/settings/emails). Omitting both Git identity fields lets GitHub publish your primary email. Without repository credentials, Flake Watch still fixes and verifies, and the patch waits in the morning report. You can also keep the settings in `.env`, which Git ignores, and load it with `set -a; . ./.env; set +a`.
7. **Run.** One visit to each suite, then the full night:
   ```sh
   T=../flake-watch-night-target
   FLAKE_WATCH_MERGE=off npm run shift -- --id smoke-v022 --minutes 0 --fixture $T/fixture
   npm run shift -- --id night-v02 --fixture $T/fixture --fixture $T/examples/semver --fixture $T/examples/dayjs --fixture $T/examples/slugify
   npm run status -- night-v02 --watch
   npm run verify -- night-v02
   ```

By default a shift lasts 360 minutes, with 15 minutes between rounds. Restart a stopped shift with the same ID and suite list. Every setting is listed in [.env.example](.env.example).

## Pull the plug

```sh
npm run demo:recovery -- plug-fix                 # SIGKILL while Tirion is writing the fix
npm run demo:recovery -- plug-gate --at gate --fixture ../flake-watch-night-target/fixture
                                                  # SIGKILL while the pull request waits for SonarQube
```

The first drill waits until Omega has started Tirion, then kills Flake Watch with SIGKILL. Tirion keeps running on its own at that point. The restart finds the cut-off attempt, stops that Tirion process, marks the attempt abandoned, resumes Omega's workflow at the saved step and starts a fresh attempt. The scan is not repeated. The second drill needs pull requests configured and a suite inside `FLAKE_WATCH_REPO_ROOT`. Its restart keeps the verified fix, does not ask Tirion again, and finds the existing pull request instead of opening another.

## December 22 live shift

Flake Watch v0.2.2 completed **44 cycles in 6h 7m 40.699s** using Qwen3-4B, with zero restarts. Across four suites it scanned 330 test orders and recorded 88 failure observations across eight distinct failing orders.

Tirion produced one verified retry-policy patch. Six fresh retests passed and ten later cycles reused that verification. The patch stayed on [target PR #1](https://github.com/sanjucoder-96/flake-watch-night-target/pull/1) because GitHub reported no SonarQube check for the verified revision `fc5de14`. Staging did not advance during this run.

Read the [morning report](runs/night-live-20261222-020547/morning-report.md) or check the [event log](runs/night-live-20261222-020547/events.jsonl) with `npm run verify -- night-live-20261222-020547`. This run is separate from the earlier four-suite and recovery evidence below.

## Inspect a run

Each run is a folder in `runs/<id>/`: `events.jsonl`, `morning-report.md`, an offline `report.html`, and one folder per visit with `scan.json`, `fix.json`, `verification.json`, `gate.json`, `checkpoint.json`, and for each Tirion attempt its prompt, JSONL transcript, result file and patch. `tirion-attempts.json` lists the attempts, and `fixes.json` is the night's ledger. Omega's own subagent records are in `tirion-sessions.json`, encrypted at rest with the key in `~/.omega/store.key` unless you set `OMEGA_STORE_ENCRYPTION=off`.

## Safety

- Tirion works only in a disposable copy that is its own Git repository. Writing outside it asks for permission, and `fail-on-ask` ends the run instead.
- Flake Watch removes GitHub and SonarQube credentials from Tirion's environment and passes only allowed variables.
- The guardrails reject added, deleted or renamed files, mode changes, non-JavaScript files, harness and configuration edits, renamed tests and new skips, before any test runs. In test code every existing line must stay as it was, in place and unwrapped. Added lines may not exit early, mock code, or replace `assert` or `expect`.
- Pull requests go into `main` for a person to review. Flake Watch merges only into `night-shift/staging`, only after SonarQube passes on that pull request, and only the exact commit it verified. A closed pull request stays closed. The worker reads the scanned files at a pinned base revision and checks that revision after the gate passes and immediately before requesting a merge. GitHub handles the last read and the merge separately. A push to the fix branch after verification holds the fix for a person.
- The worker checks a digest of edited paths and contents before and after verification and again before publishing. It compares those contents with the gated commit. Missing or changed evidence requires a fresh run.
- Added statements cannot reference existing test or hook locals, including objects declared with `const`, or use Sinon stubs. The checks are conservative and may reject legitimate cleanup. Keep cleanup independent of existing local variables.
- Set `FLAKE_WATCH_MERGE=off` to open the pull request and observe its gate without merging. Changing the PR base or staging destination disables publication.
- Run only suites you trust. Tests run as real Node processes with access to your files.

## Use another suite

### Native Node tests

For a quick check, use `npm run scan -- --fixture examples/slugify` with a trusted directory inside the project. For agent analysis, pass `--fixture /path/to/tests` to the shift command. A directory without a manifest is scanned for 2–30 top-level `*.test.js`, `*.test.mjs` or `*.test.cjs` files. Each file is one unit. The runner executes an ordered pair in a fresh process with Node’s test isolation disabled inside that pair. This exposes shared state that a normal process-per-file run can hide. A failure here only matters when your application or test harness shares a process.

In v0.1 native mode was diagnostic only. In v0.2 Tirion may add cleanup to a native test, under the guardrails below. It expects tests registered in the named files, at least one runnable test per file and a maximum of ten seconds per child process. It does not load framework-specific runners or custom environment variables. Run only code you trust. A child process has access to the local filesystem.

### Adapter suites

Put 2 to 30 unique test names in `test-cases.json`, and implement `cases.mjs` to run the names given on the command line in order and print one JSON line per test with its `name`, boolean `passed`, and optional `expected` and `actual`. See [the adapter](fixture/cases.mjs). Tirion may not edit `cases.mjs` or `test-cases.json`. The fix belongs in the code under test. A scan of n tests checks n × (n − 1) orders.

## Code quality

GitHub Actions runs the tests with coverage on every push and pull request. SonarQube Cloud analyzes `main` and every pull request. Each fix pull request in the night target needs its own passing gate before Flake Watch merges it into staging. The v0.2 and v0.2.1 changes were checked locally with the SonarJS rules from `eslint-plugin-sonarjs` 4.2.3 (no findings) before release. That local check is not the SonarQube gate itself.

## Evidence from v0.1, 17 to 20 December

These runs used v0.1. In v0.1 Flake Watch built a one-line patch from fixed rules, and Tirion's answer was kept only when it matched that line. v0.2 replaces this with the Tirion worker above. The v0.1 logs, reports and patches below are unchanged.

[v0.1 demo, 2m 45s](docs/flake-watch.mp4) · [v0.1 morning report with audio](https://github.com/sanjucoder-96/nightshift-flake-watch/raw/refs/heads/main/docs/morning-report.html) · [Six-hour log](runs/rotating-retry/events.jsonl) · [v0.1 recovery drill](runs/demo-recovery/supervisor.txt)

### Real-world test-order regression

In [Web Downloader Extension](https://github.com/SeoWeb/Web-Downloader-Extension), a test simulated a server outage. The suite cleared the mock’s call history but left it rejecting requests. When the stale-record test ran next, it expected `"uploading"` and received `null`. The upstream fix reset the mock between tests.

| Test sequence | [Before the fix](https://github.com/SeoWeb/Web-Downloader-Extension/commit/3927039f88a1b93d3c5ffae77bdbfe3811f269eb) | [Upstream fix](https://github.com/SeoWeb/Web-Downloader-Extension/commit/b6769962679418e6e688c50d630c5822d736df4e) |
| --- | --- | --- |
| Each test alone | Both passed twice | Both passed twice |
| Rejected mock → stale-record test | Stale-record test failed twice | Both passed |
| Stale-record test → rejected mock | Both passed | Both passed |

[Download the interactive report](https://raw.githubusercontent.com/sanjucoder-96/nightshift-flake-watch/main/docs/web-downloader/report.html) · [Before scan](docs/web-downloader/cycle-1/scan.json) · [Fixed scan](docs/web-downloader/cycle-2/scan.json) · [Run log](docs/web-downloader/events.jsonl)

```bash
npm ci
npm run benchmark:upstream
```

Use Node.js 22.18 or later, Git, Bash and tar. The benchmark downloads both revisions and installs their locked dependencies with pnpm 10.34.6. It runs two original tests with Vitest 4.1.9 and prints the path to an offline report. This reproduction runs separately from the overnight examples.

![Four suites, two proposed patches and a review queue](docs/report.png)

### Start with the handoff

Open the [downloaded HTML file](https://github.com/sanjucoder-96/nightshift-flake-watch/raw/refs/heads/main/docs/morning-report.html) in a browser. The report works offline. Select **Listen** for a short voice note and transcript, or **Show decisions** to see five items from 84 scans.

- **Scans 81 and 82** show the two edits. Compare the before and after matrices, then inspect the diff. Both patches need human review.
- **Scan 54** shows why Flake Watch withheld a retry-policy edit even though a later scan succeeded.
- **Scans 83 and 84** flag a global locale and a shared character map. Both need isolation decisions from the developer.

The queue groups repeat decisions and opens the latest matching scan. The scan selector and timeline keep the full history. The audio was recorded specifically for this export. Fresh reports generate their own counts and review queue without reusing this recording.

### Check your own Vitest project

Use a trusted project with Vitest 4 installed in its local `node_modules`. By default, the workspace is the directory containing the Flake Watch checkout. The project and Vitest executable must resolve inside it. For a project elsewhere, set `FLAKE_WATCH_WORKSPACE` to that trusted directory. From the Flake Watch checkout, list tests in one file, then supply two full titles or unique parts of their names.

```sh
npm run vitest -- --project ../shop tests/cart.test.ts
npm run vitest -- --project ../shop tests/cart.test.ts "adds an item" "starts empty"
```

The file path is relative to the selected project. Each selection must identify one sequential test. Each Vitest process has a 30-second timeout. The scanner starts a fresh process for each attempt, runs each test twice alone and tries up to 12 shuffle seeds to find both orders. It checks the observed order on every run. A failure counts only if both tests pass alone and the same failure recurs in the same order.

Open the printed report and select a matrix cell for the shuffle seed. The adjacent `cycle-1/scan.json` records full titles, orders and outcomes. A failing baseline blocks the pair. Ambiguous names, retries, concurrent tests and missing orders stop the scan. This command runs local tests and produces evidence for review. It requires no model or account.

### Four suites, two repair decisions

In the [recorded four-suite run](runs/cross-suite/morning-report.md), eight of 30 ordered pairs failed twice. Two changes were verified across all 18 orders in the affected suites. The other two suites each need manual review.

| Example | What went wrong | Before → after |
| --- | --- | --- |
| [semver](examples/semver) | Sorting a shared release list changes the last published backport from `1.10.0` to `2.0.0`. | [2 → 0 in 12 orders](runs/cross-suite/cycle-1/verification.json). The [patch](runs/cross-suite/cycle-1/candidate.patch) keeps the comparator. |
| [Retry policy](fixture) | One caller sets the shared delay to zero. A second caller expects 25 ms. | [4 → 0 in 6 orders](runs/cross-suite/cycle-2/verification.json). The [patch](runs/cross-suite/cycle-2/candidate.patch) copies the defaults. |
| [Day.js](examples/dayjs) | A French invoice switches the [global locale](https://day.js.org/docs/en/i18n/changing-locale). An English receipt prints `mars` instead of `March`. | [1 in 6 orders](runs/cross-suite/cycle-3/scan.json). Use a per-instance locale or restore it in teardown. |
| [slugify](examples/slugify) | A custom mapping persists in the [process-wide character map](https://github.com/simov/slugify#extend). | [1 in 6 orders](runs/cross-suite/cycle-4/scan.json). Isolate the change or load a fresh module. |

These are purpose-built examples of mistakes in calling code. The three npm packages behave as documented. The retry utility is intentionally defective. Use [the timestamped events](runs/cross-suite/events.jsonl) to trace each decision.

### Can the scanner tell a real cleanup from a missing one?

Run `npm run benchmark` after `npm ci`. The command compares two suites offline and prints the path to the interactive report. Both use the same three cases adapted from [slugify v1.6.6](https://github.com/simov/slugify/blob/75ea6ab966f5041d0eb53e55436f1f00d07c9b1f/test/slugify.js#L280-L287). The only change is whether the test clears the module cache before reloading slugify.

| Cleanup | Orders checked | Failures reproduced twice |
| --- | ---: | ---: |
| Upstream cache reset retained | 6 | 0 |
| Cache reset deliberately skipped | 6 | 1 |

The `emptyMap` case makes the Cyrillic letter `ъ` map to an empty string. Without cleanup, `cyrillic` then receives `foo-bar-baz` instead of `foo-u-bar-baz`. Both tests pass alone and in reverse order. The whitespace test passes in every order.

```sh
npm run replay -- --fixture benchmarks/slugify/missing-reset emptyMap cyrillic
npm run replay -- --fixture benchmarks/slugify/with-reset emptyMap cyrillic
```

This is a controlled mutation of [three upstream tests](benchmarks/slugify/upstream.mjs) under their [MIT license](benchmarks/slugify/LICENSE). Both variants use a digit filter in place of the upstream empty character class. Neither filter removes anything from the test input. The published package passes the control. The [regression test](test/benchmark.test.mjs) checks both variants on every push. The benchmark runs separately from the overnight shifts.

### Six-hour four-suite run

On December 19, 2026, Flake Watch completed **21 rounds across four suites** on [commit 74a9664](https://github.com/sanjucoder-96/nightshift-flake-watch/commit/74a96646664cb2ea33665e1debf8ad52b28e36dd). The [event log](runs/rotating-retry/events.jsonl) spans 09:58:35.492 to 16:02:07.416 UTC, or **6h 3m 31.924s**. All 84 cycles finished with zero logged errors or restarts. The 20 scheduled gaps between rounds accounted for 4h 48m 28.625s of that time. The last wait was shorter so the final round could begin at six hours.

[Browse all 84 decisions](runs/rotating-retry/morning-report.md) · [Download the offline report](https://github.com/sanjucoder-96/nightshift-flake-watch/raw/refs/heads/main/runs/rotating-retry/report.html) · [Final handoff](runs/rotating-retry/cycle-84/handoff.json)

Each round checked the same 30 ordered pairs, rotating the starting pair. **Eight distinct orders** failed twice each round. The 168 confirmed failures below count repeated observations. The 41 verified cycles produced **two distinct patches**. All 372 retests on disposable copies passed.

| Suite | Orders checked | Confirmed failures | Verified cycles | Manual reviews | Orders retested |
| --- | ---: | ---: | ---: | ---: | ---: |
| [semver](runs/rotating-retry/cycle-81/verification.json) | 252 | 42 | 21 | 0 | 252 |
| [Retry policy](runs/rotating-retry/cycle-82/verification.json) | 126 | 84 | 20 | 1 | 120 |
| [Day.js](runs/rotating-retry/cycle-83/scan.json) | 126 | 21 | 0 | 21 | 0 |
| [slugify](runs/rotating-retry/cycle-84/scan.json) | 126 | 21 | 0 | 21 | 0 |
| **Total** | **630** | **168** | **41** | **43** | **372** |

Tirion returned a [copy before sorting](runs/rotating-retry/cycle-81/candidate.patch) or a [fresh retry policy](runs/rotating-retry/cycle-82/candidate.patch) in 41 of 42 requests. In [cycle 54](runs/rotating-retry/cycle-54/proposal.json), the response exceeded the one-line edit limit. Flake Watch withheld the patch. Day.js and slugify are diagnostic suites, so all 42 of those decisions went to manual review.

Run `npm run verify -- rotating-retry` for the continuity check and per-suite totals. The [raw handoff](runs/rotating-retry/cycle-81/handoff.json) for a verified edit can be as terse as `ISOLATION`. Agent explanations can also misidentify which caller changed a value. Check the actual diff and test matrix before applying either edit. All 84 gate readings refer to [one passing SonarQube analysis](https://github.com/sanjucoder-96/nightshift-flake-watch/runs/155626166277) of the recorded commit. A proposed patch needs its own review and CI.

These totals cover only `rotating-retry`. An interrupted attempt was excluded. The demo opens with the Web Downloader regression. It also shows this four-suite shift, a separate recovery drill and the SonarQube result for the slugify benchmark. The [original HTML](runs/rotating-retry/report.html) is unchanged. The [narrated edition](docs/morning-report.html) reads the same 84 cycles and 1,178 events.

### Earlier overnight run with one suite

On December 18, 2026, the release worker ran from **13:27:19 to 19:29:01 UTC** on [commit cdc7cb9](https://github.com/sanjucoder-96/nightshift-flake-watch/commit/cdc7cb970fb6dd257519d590240bd06488e7bc07). It completed **23 cycles in 6h 1m 42s** with zero restarts and zero logged errors. This elapsed time includes scheduled waits between cycles. The [crash drill](runs/recovery-release/supervisor.txt) ran separately.

| Retry policy suite | Original | Patched copy |
| --- | ---: | ---: |
| Ordered pairs checked across 23 cycles | 138 | 138 |
| Failing pair results | 92 | 0 |
| Distinct failing orders | 4 | 0 |

Tirion proposed the same [one-line change](runs/release-shift/cycle-23/candidate.patch) in every cycle. Each cycle reproduced the same four failures twice and retested all six orders on a disposable copy. The source stayed unchanged. All 23 gate readings refer to the same [passing SonarQube check](https://github.com/sanjucoder-96/nightshift-flake-watch/actions/runs/50304802064) for the release commit. The gate covers the project code. The patch still needs human review.

[Timestamped log](runs/release-shift/events.jsonl) · [Offline HTML report](runs/release-shift/report.html) · [First scan](runs/release-shift/cycle-1/scan.json) · [Final verification](runs/release-shift/cycle-23/verification.json)

Run `npm run verify -- release-shift` from the repository root to audit the recorded sequence. The raw agent drafts sometimes misidentify the shared object or describe the edit imprecisely. Use the diff and the before-and-after matrix to check those claims.

### Follow the demo evidence

1. **Build.** The [Tirion stream excerpt](docs/tirion-build.json) shows the original generated workflow steps in order. Compare them with [the running workflow](src/workflow.mjs).
2. **Recovery.** The [supervisor output](runs/demo-recovery/supervisor.txt) records the process change. The [event log](runs/demo-recovery/events.jsonl) contains one completed scan and a resume at repair. All [six retests](runs/demo-recovery/cycle-1/verification.json) passed. This separate drill on `c87b06e` contributes no time to the six-hour shift.
3. **Quality gate.** [SonarQube flagged an empty character class](https://github.com/sanjucoder-96/nightshift-flake-watch/actions/runs/50487050533) in the benchmark. The [filter change](https://github.com/sanjucoder-96/nightshift-flake-watch/commit/6130266c3d237e4911f715a58c9b1fd8365e5540) kept both control results intact. [The next gate passed](https://github.com/sanjucoder-96/nightshift-flake-watch/actions/runs/50487149827).

### Evidence boundaries

The short four-suite run used `7129f1e`. The earlier recovery and single-package runs used `d36fd20`. Their HTML and Markdown were rendered again after improving the wording for verified patches. The raw logs, decisions and scan results are unchanged. The recovery drill deliberately interrupts one process. It demonstrates checkpoint recovery and is separate from both uninterrupted six-hour runs. Each cycle scans the original suite, with a rotated starting pair, and verifies edits in a fresh copy. Repeating the same suite measures repeatability, so four failures seen over multiple scans still represent four distinct orders.

## Build tools

- **Tirion** generated drafts of the v0.1 Omega workflow, repair module, array rules, morning report counts and slugify cases, using a local llama.cpp model ([stream excerpt](docs/tirion-build.json)). In v0.2 Tirion is also the only writer of fixes during a night shift.
- **Claude (Anthropic)** wrote the v0.2 changes listed in [CHANGES.md](CHANGES.md): the Tirion worker, guardrails, verifier handoff, SonarQube pull request gate, ledger, report changes, drills and tests. It also wrote v0.2.1, which fixes three findings from an outside review: stricter test guardrails, a gate tied to the exact pull request and commit, and a staging merge of the verified commit.
- **AI coding assistance** supported the v0.1 scanner, integration fixes, tests, report and demo tooling, and the v0.2.2 guardrail and gatekeeper changes and regression tests.
- **Omega** (`@future-agi/omega-core` 1.5.0) runs the agents, supervises Tirion, saves checkpoints and carries verified handoffs. The checkpoint design follows [Omega cookbook 39](https://docs.futureagi.com/docs/omega/cookbook/39-crash-safe-workflow/).
- The v0.1 demo and report voice note use local synthetic narration from [Piper's LJSpeech voice](https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/ljspeech/high).
