# Changes

## 0.2.2

- Added test statements cannot use the original test or hook’s local variables, including objects declared with `const`. This conservative rule also blocks some harmless reads. Keep cleanup independent of those variables.
- Added Sinon stubs and references to imported Sinon helpers are rejected, including named imports, aliases and destructured CommonJS imports.
- The worker records a SHA-256 digest over edited paths and UTF-8 contents during review. It checks that digest before and after the order matrix, then publishes the same strings it checked against the verification record. The gate compares the gated commit’s file contents before merging. Older candidates without digests need fresh verification.
- Only pull requests into `main` and merges into `night-shift/staging` are supported. Invalid branch settings stop publication. Use `FLAKE_WATCH_MERGE=off` to exercise the PR gate without merging.
- The gate reads the scanned files at a fixed base revision, checks that revision again after SonarQube passes and just before requesting a merge, and stops if it moved. GitHub handles the last read and merge as separate requests.
- Eight regression tests cover guardrails, changed candidates, branch settings, base movement, repair rounds and a smoke run with merging disabled. The tests use local service doubles. Live SonarQube and overnight results require separate evidence.

## 0.2.1, 21 December 2026

Claude (Anthropic) wrote this release at the author's request. It fixes three findings from an outside review of 0.2.0. Each finding was reproduced on 0.2.0 first, and each now has tests.

### A weakened test no longer passes the guardrails

- In 0.2.0 the guardrails compared only the literal values in assertions. These edits all passed: replacing the value under test (`expect(add(1, 2)).toBe(3)` became `expect(3).toBe(3)`), wrapping an assertion in `try` or `if`, an early `return`, moving an assertion into a function nobody calls, adding `.not`, and replacing `assert.equal`.
- Now every existing line of every test and hook must stay unchanged and in its place. Reformatting and comments are fine. Tirion may only add lines, such as `t.after()` cleanup or a new hook. A test may gain its context parameter `t`, and nothing else about its declaration may change: no new options such as `retry` or `timeout`.
- Added lines may not return or throw early, call `process.exit`, mock or stub code, replace or shadow `assert` or `expect`, or overwrite a variable the test declares.
- These rules apply to every edited file that declares tests or makes assertions, not only `*.test.*` files. Code under test may not start loading a test or assertion library. Tool configuration files such as `vitest.config.mjs` may not change.
- [The rules](src/fix-rules.md) and the prompt now tell Tirion this up front. A rejection names the exact line, and the verifier hands it back to Tirion as before.

### The gate counts only this pull request's analysis

- In 0.2.0 a SonarQube check without a pull request number was accepted as the pull request's gate. A branch analysis of the same commit could therefore let a fix into staging.
- Now only SonarQube Cloud's check for this project, this pull request number and this exact commit counts. If SonarQube has analyzed the commit only as a branch, the gate stays pending, and the report says why.

### Staging gets exactly the verified commit

- In 0.2.0 the staging merge named the fix branch. A commit pushed to that branch after the gate passed would have been merged too.
- Now Flake Watch merges the gated commit by its SHA. Before merging, it checks that the pull request is still open from the fix branch into `main`, still points at that commit, and changes only the verified files. Otherwise the fix is held for a person, and the report gives the reason.

### Tests and checks

- There are 72 tests, up from 63. They cover the weakened tests the review found and others like them (a swapped value under test, wrapped or moved assertions, early exits, mocks, a replaced `assert` or `expect`, new test options), cleanup that must still pass, a branch-only SonarQube analysis, a push after the gate passed, a push at the moment of the merge, a pull request closed or retargeted during the gate, a pull request from another repository, and a fix branch with an extra file.
- No findings from the SonarJS rules in `eslint-plugin-sonarjs` 4.2.3, run locally. Line coverage of the code outside the tests is 95.7%, up from 94.9% in 0.2.0 (one coverage run of each).

### Still not tested

- As in 0.2.0, the pull request gate has not yet run against the live GitHub and SonarQube Cloud. The smoke shift in [the run guide](docs/run-guide.md) is the first live test. It also confirms that SonarQube Cloud's check links name the pull request (`pullRequest=<number>`), as its pull request links do.
- There is still no v0.2 six-hour run.

## 0.2.0, 21 December 2026

Claude (Anthropic) wrote this release at the author's request, on top of v0.1 (commit `55fe9fd`). During a night shift Tirion is still the only writer of fixes. The next changes are meant to be built in Tirion: see [docs/tirion-prompts.md](docs/tirion-prompts.md).

### Tirion writes the fix

- Omega's `SubagentSupervisor` and `LocalSandbox` start the Tirion CLI headless in a sealed copy of the suite. The copy is its own Git repository. Tirion runs in Build mode with workspace access, `fail-on-ask`, no subagents, and limits on time and model requests ([src/fixer.mjs](src/fixer.mjs)).
- Each attempt keeps its prompt, JSONL transcript, result file and patch, and records the tools Tirion used and its final answer.
- Tirion's environment holds only `TIRION_*` variables, known provider variables and the names listed in `FLAKE_WATCH_TIRION_ENV`. GitHub and SonarQube tokens never reach it.
- Tirion gets the evidence, the triage note, a static-analysis lead as a hint, and [six rules](src/fix-rules.md).
- Removed v0.1's `src/repair.mjs`. It built a one-line patch from fixed rules and kept Tirion's answer only when it matched that line.
- Failures in native Node suites now go to Tirion too. In v0.1 they were diagnostic only.

### Guardrails

- [src/guardrails.mjs](src/guardrails.mjs) reads Tirion's diff before any test runs.
- Rejected:
  - more than 3 files or 40 changed lines
  - added, deleted or renamed files, and mode changes
  - files that are not JavaScript
  - edits to `cases.mjs` or `test-cases.json`
- Every test title, expectation and skip marker must stay as it was. Tests are parsed with acorn.

### Verifier handoff

- [src/verifier.mjs](src/verifier.mjs) runs every ordered pair again on Tirion's copy.
- If the edit was rejected or an order still fails, the reason goes back to Tirion once, as an Omega verified handoff. `FLAKE_WATCH_TIRION_RETRIES` sets how many times.

### Pull request gate

- [src/gatekeeper.mjs](src/gatekeeper.mjs) and [src/github.mjs](src/github.mjs) commit a verified fix to `flake-watch/<suite>-<failure key>` and open a pull request into `main`.
- They wait for SonarQube Cloud's own check on that pull request.
- If the gate fails:
  1. SonarQube's failed conditions, issues and hotspots go back to Tirion once (`FLAKE_WATCH_SONAR_REPAIRS`).
  2. The new commit is verified again on every order.
  3. The gate is checked again.
- A passing gate leads to a merge into `night-shift/staging` only. Set `FLAKE_WATCH_MERGE=off` to leave that merge to a person.
- Flake Watch reuses an existing pull request, leaves a closed one closed, and stops the gate if the base branch changed since the scan.
- The GitHub token is a fine-grained token you create for the night repository. It is used only for GitHub API calls and is never passed to Tirion.

### Night ledger

- [src/ledger.mjs](src/ledger.mjs) keeps one entry per failure for the night.
- A failure seen again reuses its verified fix and its settled gate instead of asking Tirion again.
- A failure Tirion could not fix is tried again on a later visit, at most `FLAKE_WATCH_TRIES_PER_FAILURE` times (3 by default).

### Workflow and recovery

- The Omega workflow is now scan, triage, fix, verify, gate, handoff, with a checkpoint after each step.
- While Tirion or the gate works, heartbeat lines go into the log (`FLAKE_WATCH_HEARTBEAT_SECONDS`).
- Tirion keeps running when Flake Watch is killed with SIGKILL. On restart, Flake Watch:
  - stops that Tirion process
  - marks the attempt abandoned
  - starts a fresh attempt
- `npm run demo:recovery -- <id> --at fix|gate [--fixture <suite>]` pulls the plug at either step and checks what the restart did.

### Morning report and status

- The report opens with an Overnight summary and a Needs you list. The table has Tirion and Gate columns.
- Each failure shows:
  - the Tirion attempts: tools used, final answer, and the verifier's refutation
  - the pull request and the SonarQube check
  - the repair rounds
- The handoff agent's draft is shown beside the measured outcome, never in its place.
- `npm run status` also shows Tirion runs, pull requests and merges into staging.

### New commands

- `npm run check:tirion` runs one cycle with your installed Tirion CLI and a scripted model, and prints PASS or FAIL. This checks the plumbing only.
- `npm run make:target -- <dir>` creates the repository a night shift opens its pull requests in. Flake Watch's own tests need the example bugs to stay in this repository.

### Tests and checks

- There are 63 tests. They use stand-ins for Tirion, the model and GitHub, kept in `test-support/`.
- Removed `test/repair.test.mjs` along with `src/repair.mjs` and `src/repair-instructions.txt`.
- Line coverage is about 96%.
- No findings from the SonarJS rules in `eslint-plugin-sonarjs` 4.2.3, run locally. This local check is not the SonarQube gate. The pull request's own gate decides.

### Not done or not tested in 0.2

- There is no v0.2 six-hour run yet. The v0.1 logs, reports and patches are unchanged.
- The pull request gate was tested against a local stand-in that answers like GitHub's REST API and SonarQube Cloud's check. It has not yet run against the live services. The smoke shift in [docs/run-guide.md](docs/run-guide.md) is the first live test.
- Tirion's Vortex connection inside the night worker was not tested.
- The real Tirion CLI (0.5.0.983) was tested with a scripted model only, through `npm run check:tirion`.
