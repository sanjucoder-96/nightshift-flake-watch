# Flake Watch

A JavaScript test passes alone. Another test runs first and suddenly the same assertion fails. Flake Watch finds a repeatable two-test failure, then hands you a morning report with the failing order, the assertion, and a patch only when it can check the edit.

[Demo · 1m 48s](docs/flake-watch.mp4) · [Overnight report](runs/release-shift/morning-report.md) · [Recovery log](runs/recovery-release/events.jsonl) · [Manual review](runs/slugify-verified-gate/morning-report.md) · [SonarQube](https://sonarcloud.io/project/overview?id=sanjucoder-96_nightshift-flake-watch)

![Morning report showing the reproduced failures](docs/report.png)

## Overnight results

On December 18, 2026, the release worker ran from **13:27:19 to 19:29:01 UTC** on [commit cdc7cb9](https://github.com/sanjucoder-96/nightshift-flake-watch/commit/cdc7cb970fb6dd257519d590240bd06488e7bc07). It completed **23 cycles in 6h 1m 42s** with zero restarts and zero logged errors. This elapsed time includes scheduled waits between cycles. The [crash drill](runs/recovery-release/supervisor.txt) ran separately.

| Retry policy suite | Original | Patched copy |
| --- | ---: | ---: |
| Ordered pairs checked across 23 cycles | 138 | 138 |
| Failing pair results | 92 | 0 |
| Distinct failing orders | 4 | 0 |

Tirion proposed the same [one-line change](runs/release-shift/cycle-23/candidate.patch) in every cycle. Each cycle reproduced the same four failures twice and retested all six orders on a disposable copy. The source stayed unchanged. All 23 gate readings refer to the same [passing SonarQube check](https://github.com/sanjucoder-96/nightshift-flake-watch/actions/runs/50304802064) for the release commit. The gate covers the project code. The patch still needs human review.

[Timestamped log](runs/release-shift/events.jsonl) · [Offline HTML report](runs/release-shift/report.html) · [First scan](runs/release-shift/cycle-1/scan.json) · [Final verification](runs/release-shift/cycle-23/verification.json)

Run `npm run verify -- release-shift` from the repository root to audit the recorded sequence. The raw agent drafts sometimes misidentify the shared object or describe the edit imprecisely. Use the diff and the before-and-after matrix to check those claims.

## Try it without a model

Use Node.js 22.18 or newer. Run these commands from the project root. Each scan prints the path to a self-contained HTML report.

```sh
npm ci
npm test
npm run scan
npm run scan -- --fixture examples/slugify
```

| Case | What failed | Live workflow result |
| --- | --- | --- |
| [Retry policy](fixture/retry-policy.mjs) | Four of six orders fail. Setting a delay to 0 changes the default for the next caller. | [Tirion proposed a fresh target](runs/recovery-release/cycle-1/candidate.patch). All six orders passed on a copy. |
| [Slugify 1.6.6](examples/slugify) | One of six orders fails. Extending the symbol map changes the next test’s result from `unicode-love-is` to `unicode-love-is-radioactive`. | [Manual review](runs/slugify-verified-gate/cycle-1/verification.json). Flake Watch identified the pair and left the source alone. |

The first case is an intentionally defective utility. The second uses three ordinary Node tests written against the published npm package. Its [documented process-wide mapping](https://github.com/simov/slugify#extend) is expected behavior. The isolation mistake belongs to the example tests. Run the mapping-changing test in its own process or load a fresh module for the next test.

For the agent runs, download the [repair report](runs/recovery-release/report.html) or [manual review report](runs/slugify-verified-gate/report.html) using GitHub’s raw file download. Open it locally, pick an order, and toggle **Before** and **After** to compare the same two tests where a patch exists. The raw scan command only diagnoses failures.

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
npm run shift -- --id symbols --fixture examples/slugify --minutes 0
npm run shift -- --id overnight
```

A full shift scans at the start, 15 minutes after each completed cycle, and once more at the six-hour mark. Keep the host and model running. Use `--minutes` and `--interval-minutes` to customize the schedule. To recover a stopped shift, rerun the same command with its original ID. A finished ID reopens the saved report.

From a second terminal, inspect the latest logged activity with `npm run status -- overnight`. This reads the log, so use the timestamp to distinguish a scheduled wait from stale output. After completion, run `npm run verify -- overnight`. The audit checks timestamps, cycle order, Omega completion records and counts. It rejects restarts, logged errors, gaps over the configured interval plus one minute, and durations under six hours. Use an interval of 15 minutes or less for this audit. A local log documents activity but cannot prove its own authenticity.

## How the agents work

1. The scanner runs each case twice in isolation and checks every ordered pair in fresh processes. It retries suspected failures and requires an identical failure signature. Unstable baselines, inconsistent pairs and persistent failures stay separate from confirmed order dependencies.
2. The Omega triage agent receives the measured counts and a representative witness. Its diagnosis travels with that witness to Tirion.
3. The repair tool accepts a single edit that gives a two-argument `Object.assign` call a fresh target while preserving both existing identifiers. Unsupported or ambiguous cases go to manual review. Verification repeats the entire matrix against the candidate copy. The source suite stays intact.
4. The Omega handoff agent gets the measured verification results and produces a short note. If an edit is absent or failed, a factual summary replaces the draft to prevent a false suggestion that a patch is ready. For verified edits the report uses the measured outcome and a review tip based on the draft. The original draft remains in `handoff.json` and can contain mistakes. All patches require human review.

The workflow checkpoints to disk at every Omega superstep. The [recovery drill](runs/recovery-release/supervisor.txt) sends SIGKILL once the repair step begins. It checks the saved next step, starts another process and asserts that the scan ran exactly once. An in-flight step can retry. Completed steps are restored from the checkpoint.

## Inspect the evidence

Open `runs/<id>/report.html` in a browser. It works offline. Select any cell to inspect a test order, compare expected and actual values, and inspect a proposed patch. The timeline shows restarts. The run directory also contains a Markdown handoff, `events.jsonl`, and a directory per scan with the scan, proposal, verification and checkpoint artifacts.

For the bundled sample, inspect the patch with `git apply --check runs/<id>/cycle-1/candidate.patch`. Keep the intentionally defective sample available for future demonstrations.

## Use another suite

### Native Node tests

For a quick check, use `npm run scan -- --fixture examples/slugify` with a trusted directory inside the project. For agent analysis, pass `--fixture /path/to/tests` to the shift command. A directory without a manifest is scanned for 2–30 top-level `*.test.js`, `*.test.mjs` or `*.test.cjs` files. Each file is one unit. The runner executes an ordered pair in a fresh process with Node’s test isolation disabled inside that pair. This exposes shared state that a normal process-per-file run can hide. A failure here only matters when your application or test harness shares a process.

Native mode is diagnostic only. It expects tests registered in the named files, at least one runnable test per file and a maximum of ten seconds per child process. It does not load framework-specific runners or custom environment variables. Run only code you trust. A child process has access to the local filesystem.

### Adapter and repair

Pass `--fixture /path/to/suite` to point at a trusted, self-contained directory. The automatic repair path supports flat directories of regular files and expects the target line to be a standalone return statement in a newline-terminated .mjs module. Put 2–30 unique test names in `test-cases.json`. Implement `cases.mjs` to execute the names passed on the command line in order. Print one JSON line per test with its `name`, boolean `passed`, and optional `expected` and `actual` fields. See [the adapter](fixture/cases.mjs). The runner executes real Node processes, so the suite must be trusted. A scan of n tests checks n × (n − 1) orders. Longer dependency chains may require a separate investigation.

## Code quality

The GitHub workflow runs the tests with coverage. For SonarQube Cloud automatic analysis, import the public repository and set the GitHub variable `SONAR_PROJECT_KEY` if the key differs from the default in the workflow. On a push, the check waits for the matching commit to be analyzed before reading the gate. For CI-based analysis, set repository variables `SONAR_PROJECT_KEY` and `SONAR_ORGANIZATION` and the secret `SONAR_TOKEN` after choosing CI analysis. CI waits for the configured quality gate.

Set `SONAR_PROJECT_KEY` in the worker environment to read the public default-branch gate on each scan. A configured gate that fails or cannot be reached holds the report’s download button. A passing local test matrix only verifies the candidate against this suite. The project gate describes the analyzed default branch.

For a commit-specific check, also export `SONAR_GITHUB_REPO=sanjucoder-96/nightshift-flake-watch` with `SONAR_PROJECT_KEY=sanjucoder-96_nightshift-flake-watch`. Use your own project and repo for a fork. This mode checks the public GitHub API for SonarQube Cloud’s check on the recorded main commit. It requires a clean source tree, Git at `/usr/bin/git`, the matching project and an explicit passing verdict. A missing, pending or ambiguous result holds the download. This is a snapshot at scan time. A local repair still needs separate CI after review.

## Evidence boundaries

The linked short runs were recorded on `d36fd20`. Their HTML and Markdown were rendered again after improving the wording for verified patches. The raw logs, decisions and scan results are unchanged. The recovery drill deliberately interrupts one process. It demonstrates checkpoint recovery and is separate from the uninterrupted six-hour shift. Each cycle scans the original suite, with a rotated starting pair, and verifies edits in a fresh copy. Repeating the same suite measures repeatability, so four failures seen over multiple scans still represent four distinct orders.

## Build tools

Tirion generated drafts of the Omega workflow, repair module and slugify cases using a local llama.cpp model. The slugify cases were converted to native Node tests. Additional AI coding assistance supported the scanner, integration fixes, tests, report and demo tooling. Omega runs the two live agents and handles workflow recovery. The checkpoint design follows [Omega cookbook 39](https://docs.futureagi.com/docs/omega/cookbook/39-crash-safe-workflow/).
