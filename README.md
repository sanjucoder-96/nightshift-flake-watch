# Flake Watch

**Which test ran first?** Flake Watch runs each test alone, tries both orders and repeats the failure. For supported JavaScript mutations, it checks a proposed patch on a disposable copy and leaves the decision to a developer.

[Watch the 2m 45s demo](docs/flake-watch.mp4) · [Morning report with audio](https://github.com/sanjucoder-96/nightshift-flake-watch/raw/refs/heads/main/docs/morning-report.html) · [Try your own tests](#check-your-own-vitest-project) · [Six-hour run](#six-hour-four-suite-run) · [Timestamped log](runs/rotating-retry/events.jsonl) · [Recovery drill](runs/demo-recovery/supervisor.txt) · [SonarQube](https://sonarcloud.io/project/overview?id=sanjucoder-96_nightshift-flake-watch)

## Real-world test-order regression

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

## Start with the handoff

Open the [downloaded HTML file](https://github.com/sanjucoder-96/nightshift-flake-watch/raw/refs/heads/main/docs/morning-report.html) in a browser. The report works offline. Select **Listen** for a short voice note and transcript, or **Show decisions** to see five items from 84 scans.

- **Scans 81 and 82** show the two edits. Compare the before and after matrices, then inspect the diff. Both patches need human review.
- **Scan 54** shows why Flake Watch withheld a retry-policy edit even though a later scan succeeded.
- **Scans 83 and 84** flag a global locale and a shared character map. Both need isolation decisions from the developer.

The queue groups repeat decisions and opens the latest matching scan. The scan selector and timeline keep the full history. The audio was recorded specifically for this export. Fresh reports generate their own counts and review queue without reusing this recording.

## Reproduce the problem

Use Node.js 22.18 or newer. No model or account is needed for these commands.

```sh
npm ci
npm run showcase
npm run replay -- --fixture examples/semver versionOrder latestBackport
```

The showcase prints the path to an offline report. The replay runs each case alone and both orders in fresh processes. Try **Reverse order** in the morning report to compare the same two tests. **Reproduce this pair** gives you the matching command for project-local suites. Only a live shift requests repairs.

## Check your own Vitest project

Use a trusted project with Vitest 4 installed in its local `node_modules`. By default, the workspace is the directory containing the Flake Watch checkout. The project and Vitest executable must resolve inside it. For a project elsewhere, set `FLAKE_WATCH_WORKSPACE` to that trusted directory. From the Flake Watch checkout, list tests in one file, then supply two full titles or unique parts of their names.

```sh
npm run vitest -- --project ../shop tests/cart.test.ts
npm run vitest -- --project ../shop tests/cart.test.ts "adds an item" "starts empty"
```

The file path is relative to the selected project. Each selection must identify one sequential test. Each Vitest process has a 30-second timeout. The scanner starts a fresh process for each attempt, runs each test twice alone and tries up to 12 shuffle seeds to find both orders. It checks the observed order on every run. A failure counts only if both tests pass alone and the same failure recurs in the same order.

Open the printed report and select a matrix cell for the shuffle seed. The adjacent `cycle-1/scan.json` records full titles, orders and outcomes. A failing baseline blocks the pair. Ambiguous names, retries, concurrent tests and missing orders stop the scan. This command runs local tests and produces evidence for review. It requires no model or account.

## Four suites, two repair decisions

In the [recorded four-suite run](runs/cross-suite/morning-report.md), eight of 30 ordered pairs failed twice. Two changes were verified across all 18 orders in the affected suites. The other two suites each need manual review.

| Example | What went wrong | Before → after |
| --- | --- | --- |
| [semver](examples/semver) | Sorting a shared release list changes the last published backport from `1.10.0` to `2.0.0`. | [2 → 0 in 12 orders](runs/cross-suite/cycle-1/verification.json). The [patch](runs/cross-suite/cycle-1/candidate.patch) keeps the comparator. |
| [Retry policy](fixture) | One caller sets the shared delay to zero. A second caller expects 25 ms. | [4 → 0 in 6 orders](runs/cross-suite/cycle-2/verification.json). The [patch](runs/cross-suite/cycle-2/candidate.patch) copies the defaults. |
| [Day.js](examples/dayjs) | A French invoice switches the [global locale](https://day.js.org/docs/en/i18n/changing-locale). An English receipt prints `mars` instead of `March`. | [1 in 6 orders](runs/cross-suite/cycle-3/scan.json). Use a per-instance locale or restore it in teardown. |
| [slugify](examples/slugify) | A custom mapping persists in the [process-wide character map](https://github.com/simov/slugify#extend). | [1 in 6 orders](runs/cross-suite/cycle-4/scan.json). Isolate the change or load a fresh module. |

These are purpose-built examples of mistakes in calling code. The three npm packages behave as documented. The retry utility is intentionally defective. Use [the timestamped events](runs/cross-suite/events.jsonl) to trace each decision.

## Can the scanner tell a real cleanup from a missing one?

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

## Six-hour four-suite run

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

## Earlier overnight run with one suite

On December 18, 2026, the release worker ran from **13:27:19 to 19:29:01 UTC** on [commit cdc7cb9](https://github.com/sanjucoder-96/nightshift-flake-watch/commit/cdc7cb970fb6dd257519d590240bd06488e7bc07). It completed **23 cycles in 6h 1m 42s** with zero restarts and zero logged errors. This elapsed time includes scheduled waits between cycles. The [crash drill](runs/recovery-release/supervisor.txt) ran separately.

| Retry policy suite | Original | Patched copy |
| --- | ---: | ---: |
| Ordered pairs checked across 23 cycles | 138 | 138 |
| Failing pair results | 92 | 0 |
| Distinct failing orders | 4 | 0 |

Tirion proposed the same [one-line change](runs/release-shift/cycle-23/candidate.patch) in every cycle. Each cycle reproduced the same four failures twice and retested all six orders on a disposable copy. The source stayed unchanged. All 23 gate readings refer to the same [passing SonarQube check](https://github.com/sanjucoder-96/nightshift-flake-watch/actions/runs/50304802064) for the release commit. The gate covers the project code. The patch still needs human review.

[Timestamped log](runs/release-shift/events.jsonl) · [Offline HTML report](runs/release-shift/report.html) · [First scan](runs/release-shift/cycle-1/scan.json) · [Final verification](runs/release-shift/cycle-23/verification.json)

Run `npm run verify -- release-shift` from the repository root to audit the recorded sequence. The raw agent drafts sometimes misidentify the shared object or describe the edit imprecisely. Use the diff and the before-and-after matrix to check those claims.

## Run a shift

1. Install [Tirion](https://www.tirioncode.com/) and put its CLI on PATH. Install [llama.cpp](https://github.com/ggml-org/llama.cpp) with a local instruction model. The Cloud build used Qwen3-4B-Instruct-2507 Q4_K_M.
2. Start the server below. Use Tirion’s local `llamacpp` profile pointing at `http://127.0.0.1:9931/v1`. The agents access that endpoint directly. Set the same model as the Tirion Build role. A different model alias must match `NIGHTSHIFT_MODEL`. See [.env.example](.env.example) for optional overrides and export them in the shell.
3. From the project root, run a single scan, a recovery drill, or a full shift. Each new run needs its own ID.

```sh
llama-server -m /path/to/model.gguf --host 127.0.0.1 --port 9931 \
  --alias qwen3-4b --ctx-size 8192 --parallel 1 --temp 0.05
```

For example, these entries in Tirion’s user settings select the local model used here.

```toml
[model_profiles.nightshift]
provider_profile = "llamacpp"
base_model = "qwen3-4b"

[roles]
build = "nightshift"
```

Use a second terminal for the project commands.

```sh
npm ci
npm run shift -- --id smoke --minutes 0
npm run demo:recovery
npm run shift -- --id four --minutes 0 --fixture examples/semver --fixture fixture \
  --fixture examples/dayjs --fixture examples/slugify
npm run shift -- --id overnight
```

Repeat `--fixture` to rotate through trusted directories with different folder names. The worker completes each group of suites before it sleeps. With `--minutes 0` it runs each suite once. By default it waits 15 minutes between groups and completes the last group at or after the six-hour mark. Each visit rotates the starting test order. Use `--minutes` and `--interval-minutes` to customize the schedule.

Keep the host and model running. Restart the same ID with the original suite list to recover a stopped shift. The worker checks the source revision before each scan. Use a new ID if the source has changed.

From another terminal, use `npm run status -- overnight --watch` for a five-second refresh. Omit `--watch` for one snapshot. The table groups completed cycles by suite and counts repeated observations. An unfinished handoff stays out of the totals. Press Ctrl+C to stop watching without stopping the worker.

While the worker sleeps, the monitor shows the next scheduled scan in UTC. It flags a scan over a minute late or a gap of more than 16 minutes without a scheduled wait. These are log observations. A stopped process can leave a recent timestamp behind. Published runs omit local scheduling state.

After completion, run `npm run verify -- overnight`. The audit checks timestamps, cycle order, Omega completion records and counts. It rejects restarts, logged errors, gaps over the configured interval plus one minute, and durations under six hours. Use an interval of 15 minutes or less for this audit. A local log documents activity but cannot prove its own authenticity.

## How the agents work

1. The scanner runs each case twice in isolation and checks every ordered pair in fresh processes. It retries suspected failures and requires an identical failure signature. Unstable baselines, inconsistent pairs and persistent failures stay separate from confirmed order dependencies.
2. Acorn parses the module and identifies the exact statement, receiver and source line. The Omega triage agent sees that evidence alongside the observed and expected values. A library call in a native test is a lead for a developer to investigate.
3. Tirion receives the observed failure, diagnosis and source statement. The verifier accepts only a supported one-line edit with the original identifiers and comparator. It builds the patch from the validated rule, then runs the full test matrix in a copy. A missing site, ambiguous match or unstable baseline prevents the edit.
4. The Omega handoff agent recommends a review step. The report uses measured outcomes for the verdict. A model recommendation can be wrong. The original suite stays intact, and a developer reviews every patch.

The workflow checkpoints to disk at every Omega superstep. The [recorded recovery drill](runs/demo-recovery/supervisor.txt) sends SIGKILL once the repair step begins. It checks the saved next step, starts another process and asserts that the scan ran exactly once. An in-flight step can retry. Completed steps are restored from the checkpoint.

## Follow the demo evidence

1. **Build.** The [Tirion stream excerpt](docs/tirion-build.json) shows the original generated workflow steps in order. Compare them with [the running workflow](src/workflow.mjs).
2. **Recovery.** The [supervisor output](runs/demo-recovery/supervisor.txt) records the process change. The [event log](runs/demo-recovery/events.jsonl) contains one completed scan and a resume at repair. All [six retests](runs/demo-recovery/cycle-1/verification.json) passed. This separate drill on `c87b06e` contributes no time to the six-hour shift.
3. **Quality gate.** [SonarQube flagged an empty character class](https://github.com/sanjucoder-96/nightshift-flake-watch/actions/runs/50487050533) in the benchmark. The [filter change](https://github.com/sanjucoder-96/nightshift-flake-watch/commit/6130266c3d237e4911f715a58c9b1fd8365e5540) kept both control results intact. [The next gate passed](https://github.com/sanjucoder-96/nightshift-flake-watch/actions/runs/50487149827).

## Inspect the evidence

Open `runs/<id>/report.html` in a browser. It works offline. Select any cell to inspect a test order, compare expected and actual values, and inspect a proposed patch. The timeline shows restarts. The run directory also contains a Markdown handoff, `events.jsonl`, and a directory per scan with the scan, proposal, verification and checkpoint artifacts.

For the bundled sample, inspect the patch with `git apply --check runs/<id>/cycle-1/candidate.patch`. Keep the intentionally defective sample available for future demonstrations.

## Use another suite

### Native Node tests

For a quick check, use `npm run scan -- --fixture examples/slugify` with a trusted directory inside the project. For agent analysis, pass `--fixture /path/to/tests` to the shift command. A directory without a manifest is scanned for 2–30 top-level `*.test.js`, `*.test.mjs` or `*.test.cjs` files. Each file is one unit. The runner executes an ordered pair in a fresh process with Node’s test isolation disabled inside that pair. This exposes shared state that a normal process-per-file run can hide. A failure here only matters when your application or test harness shares a process.

Native mode is diagnostic only. It expects tests registered in the named files, at least one runnable test per file and a maximum of ten seconds per child process. It does not load framework-specific runners or custom environment variables. Run only code you trust. A child process has access to the local filesystem.

### Adapter and repair

Pass `--fixture /path/to/suite` to point at a trusted, self-contained directory. Automatic repair accepts a flat directory of regular files. In a newline-terminated `.mjs` module, a top-level function must have a single standalone return statement and use a module-level constant initialized with an object or dense array literal. Only these transformations are supported.

| Shared mutation | Allowed candidate |
| --- | --- |
| `Object.assign(defaults, options)` | `Object.assign({}, defaults, options)` |
| `items.sort(compare)` or `items.sort()` | `items.toSorted(compare)` or `items.toSorted()` |
| `items.reverse()` | `items.toReversed()` |

A caller might depend on in-place updates or object identity. Passing the suite does not establish equivalence for all callers. External adapters should resolve dependencies from the disposable copy as well. Put 2–30 unique test names in `test-cases.json`. Implement `cases.mjs` to execute the names passed on the command line in order. Print one JSON line per test with its `name`, boolean `passed`, and optional `expected` and `actual` fields. See [the adapter](fixture/cases.mjs). The runner executes real Node processes, so the suite must be trusted. A scan of n tests checks n × (n − 1) orders. Longer dependency chains may require a separate investigation.

## Code quality

The GitHub workflow runs the tests with coverage. For SonarQube Cloud automatic analysis, import the public repository and set the GitHub variable `SONAR_PROJECT_KEY` if the key differs from the default in the workflow. On a push, the check waits for the matching commit to be analyzed before reading the gate. For CI-based analysis, set repository variables `SONAR_PROJECT_KEY` and `SONAR_ORGANIZATION` and the secret `SONAR_TOKEN` after choosing CI analysis. CI waits for the configured quality gate.

Set `SONAR_PROJECT_KEY` in the worker environment to read the public default-branch gate on each scan. A configured gate that fails or cannot be reached holds the report’s download button. A passing local test matrix only verifies the candidate against this suite. The project gate describes the analyzed default branch.

For a commit-specific check, also export `SONAR_GITHUB_REPO=sanjucoder-96/nightshift-flake-watch` with `SONAR_PROJECT_KEY=sanjucoder-96_nightshift-flake-watch`. Use your own project and repo for a fork. This mode checks the public GitHub API for SonarQube Cloud’s check on the recorded main commit. It requires a clean source tree, Git at `/usr/bin/git`, the matching project and an explicit passing verdict. A missing, pending or ambiguous result holds the download. This is a snapshot at scan time. A local repair still needs separate CI after review.

## Evidence boundaries

The short four-suite run used `7129f1e`. The earlier recovery and single-package runs used `d36fd20`. Their HTML and Markdown were rendered again after improving the wording for verified patches. The raw logs, decisions and scan results are unchanged. The recovery drill deliberately interrupts one process. It demonstrates checkpoint recovery and is separate from both uninterrupted six-hour runs. Each cycle scans the original suite, with a rotated starting pair, and verifies edits in a fresh copy. Repeating the same suite measures repeatability, so four failures seen over multiple scans still represent four distinct orders.

## Build tools

Tirion generated drafts of the Omega workflow, repair module, array rules, morning report counts and slugify cases using a local llama.cpp model. The slugify cases were converted to native Node tests. Additional AI coding assistance supported the scanner, integration fixes, tests, report and demo tooling. Omega runs the two live agents and handles workflow recovery. The checkpoint design follows [Omega cookbook 39](https://docs.futureagi.com/docs/omega/cookbook/39-crash-safe-workflow/).

The demo uses local synthetic narration from [Piper’s LJSpeech voice](https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/ljspeech/high). It includes selectable English captions. The recorded build stream, workflow events and recovery output are condensed for time. The report voice note uses the same synthetic voice.
