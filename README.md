# Flake Watch

An overnight debugger for JavaScript tests that pass alone and fail together. Flake Watch finds a two-test reproduction, asks Tirion for a narrowly scoped patch, and runs the same checks against a disposable copy. In the morning you get a reviewable diff, evidence for each test order, and a timeline of every Omega checkpoint.

The [recorded recovery drill](runs/recovery-02/morning-report.md) reproduced four of six test orders, then verified a candidate with zero remaining failures. Its [timestamped log](runs/recovery-02/events.jsonl) shows one scan, a restart during repair and the final handoff. Download the [interactive HTML report](runs/recovery-02/report.html) to explore individual failures.

## Try the failure in 30 seconds

Use Node.js 22.18 or newer. The bundled retry utility has a shared-state bug. In one process, setting the delay to zero leaks into the next call. Each case passes in its own process.

```sh
node fixture/cases.mjs productionDefaults
node fixture/cases.mjs fastMode
node fixture/cases.mjs fastMode productionDefaults
```

The last command reports a delay of 0 instead of 25. Run the suite with `npm ci` and `npm test`. Automated tests use local test doubles for model and CLI calls. The live workflow below requires Tirion and a running model.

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
npm run shift -- --id overnight
```

A full shift scans at the start, 15 minutes after each completed cycle, and once more at the six-hour mark. Keep the host and model running. Use `--minutes` and `--interval-minutes` to customize the schedule. To recover a stopped shift, rerun the same command with its original ID. A finished ID reopens the saved report.

## How the agents work

1. The scanner runs each case twice in isolation and checks every ordered pair in fresh processes. It retries suspected failures and requires an identical failure signature. Unstable baselines, inconsistent pairs and persistent failures stay separate from confirmed order dependencies.
2. The Omega triage agent receives the measured counts and a representative witness. Its diagnosis travels with that witness to Tirion.
3. The repair tool accepts a single edit that gives a two-argument `Object.assign` call a fresh target while preserving both existing identifiers. Unsupported or ambiguous cases go to manual review. Verification repeats the entire matrix against the candidate copy. The source suite stays intact.
4. The Omega handoff agent gets the measured verification results and produces a short note. Use the raw results to check its interpretation. All patches require review.

The workflow checkpoints to disk at every Omega superstep. The recovery drill sends SIGKILL once the repair step begins. It checks the saved next step, starts another process and asserts that the scan ran exactly once. An in-flight step can retry. Completed steps are restored from the checkpoint.

## Inspect the evidence

Open `runs/<id>/report.html` in a browser. It works offline. Select any cell to inspect a test order, compare expected and actual values, and inspect a proposed patch. The timeline shows restarts. The run directory also contains a Markdown handoff, `events.jsonl`, and a directory per scan with the scan, proposal, verification and checkpoint artifacts.

For the bundled sample, inspect the patch with `git apply --check runs/<id>/cycle-1/candidate.patch`. Keep the intentionally defective sample available for future demonstrations.

## Use another suite

Pass `--fixture /path/to/suite` to point at a trusted, self-contained directory. The automatic repair path supports flat directories of regular files and expects the target line to be a standalone return statement in a newline-terminated .mjs module. Put 2–30 unique test names in `test-cases.json`. Implement `cases.mjs` to execute the names passed on the command line in order. Print one JSON line per test with its `name`, boolean `passed`, and optional `expected` and `actual` fields. See [the adapter](fixture/cases.mjs). The runner executes real Node processes, so the suite must be trusted. A scan of n tests checks n × (n − 1) orders. Longer dependency chains may require a separate investigation.

## Code quality

The GitHub workflow runs the tests with coverage. For SonarQube Cloud automatic analysis, import the public repository and set the GitHub variable `SONAR_PROJECT_KEY` if the key differs from the default in the workflow. On a push, the check waits for the matching commit to be analyzed before reading the gate. For CI-based analysis, set repository variables `SONAR_PROJECT_KEY` and `SONAR_ORGANIZATION` and the secret `SONAR_TOKEN` after choosing CI analysis. CI waits for the configured quality gate.

Set `SONAR_PROJECT_KEY` in the worker environment to read the public default-branch gate on each scan. A configured gate that fails or cannot be reached holds the report’s download button. A passing local test matrix only verifies the candidate against this suite. The project gate describes the analyzed default branch.

## Build tools

Tirion generated the Omega workflow and repair module using a local llama.cpp model. Additional AI coding assistance supported the scanner, integration fixes, tests, report and demo tooling. Omega runs the two live agents and handles workflow recovery. The checkpoint design follows [Omega cookbook 39](https://docs.futureagi.com/docs/omega/cookbook/39-crash-safe-workflow/).
