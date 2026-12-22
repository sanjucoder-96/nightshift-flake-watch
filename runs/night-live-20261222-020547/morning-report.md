# December 22 live shift

Run `night-live-20261222-020547` started at **2026-12-22T02:06:04.592Z** and finished at **2026-12-22T08:13:45.291Z**.
The run lasted **6h 7m 40.699s** across **44 completed cycles**. The 10 scheduled pauses totalled 2h 30m 0.994s. The worker used Qwen3-4B at commit `5028deba2e5aabef29268e19c75c869e32e8dd39`.

The scans covered **330 test orders**, including **88 failure observations across 8 distinct failing orders**.
Tirion made 19 attempts. Fresh successful verification retested **6 orders**. Later cycles can reuse a verified candidate.

| Suite | Cycles | Orders scanned | Failure observations | Verified cycles | Reused verifications | Gate outcomes |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| fixture | 11 | 66 | 44 | 11 | 10 | error 1, pending 10 |
| semver | 11 | 132 | 22 | 0 | 0 | skipped 11 |
| dayjs | 11 | 66 | 11 | 0 | 0 | skipped 11 |
| slugify | 11 | 66 | 11 | 0 | 0 | skipped 11 |

## Cycle evidence

| Cycle | Suite | Repair decision | SonarQube gate |
| --- | --- | --- | --- |
| [1](cycle-1/scan.json) | fixture | [verified](cycle-1/verification.json) | [pending](cycle-1/gate.json) |
| [2](cycle-2/scan.json) | semver | [rejected](cycle-2/verification.json) | [skipped](cycle-2/gate.json) |
| [3](cycle-3/scan.json) | dayjs | [rejected](cycle-3/verification.json) | [skipped](cycle-3/gate.json) |
| [4](cycle-4/scan.json) | slugify | [needs-review](cycle-4/verification.json) | [skipped](cycle-4/gate.json) |
| [5](cycle-5/scan.json) | fixture | [verified](cycle-5/verification.json) | [pending](cycle-5/gate.json) |
| [6](cycle-6/scan.json) | semver | [rejected](cycle-6/verification.json) | [skipped](cycle-6/gate.json) |
| [7](cycle-7/scan.json) | dayjs | [rejected](cycle-7/verification.json) | [skipped](cycle-7/gate.json) |
| [8](cycle-8/scan.json) | slugify | [rejected](cycle-8/verification.json) | [skipped](cycle-8/gate.json) |
| [9](cycle-9/scan.json) | fixture | [verified](cycle-9/verification.json) | [pending](cycle-9/gate.json) |
| [10](cycle-10/scan.json) | semver | [rejected](cycle-10/verification.json) | [skipped](cycle-10/gate.json) |
| [11](cycle-11/scan.json) | dayjs | [rejected](cycle-11/verification.json) | [skipped](cycle-11/gate.json) |
| [12](cycle-12/scan.json) | slugify | [rejected](cycle-12/verification.json) | [skipped](cycle-12/gate.json) |
| [13](cycle-13/scan.json) | fixture | [verified](cycle-13/verification.json) | [pending](cycle-13/gate.json) |
| [14](cycle-14/scan.json) | semver | [rejected](cycle-14/verification.json) | [skipped](cycle-14/gate.json) |
| [15](cycle-15/scan.json) | dayjs | [rejected](cycle-15/verification.json) | [skipped](cycle-15/gate.json) |
| [16](cycle-16/scan.json) | slugify | [rejected](cycle-16/verification.json) | [skipped](cycle-16/gate.json) |
| [17](cycle-17/scan.json) | fixture | [verified](cycle-17/verification.json) | [pending](cycle-17/gate.json) |
| [18](cycle-18/scan.json) | semver | [rejected](cycle-18/verification.json) | [skipped](cycle-18/gate.json) |
| [19](cycle-19/scan.json) | dayjs | [rejected](cycle-19/verification.json) | [skipped](cycle-19/gate.json) |
| [20](cycle-20/scan.json) | slugify | [rejected](cycle-20/verification.json) | [skipped](cycle-20/gate.json) |
| [21](cycle-21/scan.json) | fixture | [verified](cycle-21/verification.json) | [pending](cycle-21/gate.json) |
| [22](cycle-22/scan.json) | semver | [rejected](cycle-22/verification.json) | [skipped](cycle-22/gate.json) |
| [23](cycle-23/scan.json) | dayjs | [rejected](cycle-23/verification.json) | [skipped](cycle-23/gate.json) |
| [24](cycle-24/scan.json) | slugify | [rejected](cycle-24/verification.json) | [skipped](cycle-24/gate.json) |
| [25](cycle-25/scan.json) | fixture | [verified](cycle-25/verification.json) | [pending](cycle-25/gate.json) |
| [26](cycle-26/scan.json) | semver | [rejected](cycle-26/verification.json) | [skipped](cycle-26/gate.json) |
| [27](cycle-27/scan.json) | dayjs | [rejected](cycle-27/verification.json) | [skipped](cycle-27/gate.json) |
| [28](cycle-28/scan.json) | slugify | [rejected](cycle-28/verification.json) | [skipped](cycle-28/gate.json) |
| [29](cycle-29/scan.json) | fixture | [verified](cycle-29/verification.json) | [pending](cycle-29/gate.json) |
| [30](cycle-30/scan.json) | semver | [rejected](cycle-30/verification.json) | [skipped](cycle-30/gate.json) |
| [31](cycle-31/scan.json) | dayjs | [rejected](cycle-31/verification.json) | [skipped](cycle-31/gate.json) |
| [32](cycle-32/scan.json) | slugify | [rejected](cycle-32/verification.json) | [skipped](cycle-32/gate.json) |
| [33](cycle-33/scan.json) | fixture | [verified](cycle-33/verification.json) | [pending](cycle-33/gate.json) |
| [34](cycle-34/scan.json) | semver | [rejected](cycle-34/verification.json) | [skipped](cycle-34/gate.json) |
| [35](cycle-35/scan.json) | dayjs | [rejected](cycle-35/verification.json) | [skipped](cycle-35/gate.json) |
| [36](cycle-36/scan.json) | slugify | [rejected](cycle-36/verification.json) | [skipped](cycle-36/gate.json) |
| [37](cycle-37/scan.json) | fixture | [verified](cycle-37/verification.json) | [error](cycle-37/gate.json) |
| [38](cycle-38/scan.json) | semver | [rejected](cycle-38/verification.json) | [skipped](cycle-38/gate.json) |
| [39](cycle-39/scan.json) | dayjs | [rejected](cycle-39/verification.json) | [skipped](cycle-39/gate.json) |
| [40](cycle-40/scan.json) | slugify | [rejected](cycle-40/verification.json) | [skipped](cycle-40/gate.json) |
| [41](cycle-41/scan.json) | fixture | [verified](cycle-41/verification.json) | [pending](cycle-41/gate.json) |
| [42](cycle-42/scan.json) | semver | [rejected](cycle-42/verification.json) | [skipped](cycle-42/gate.json) |
| [43](cycle-43/scan.json) | dayjs | [rejected](cycle-43/verification.json) | [skipped](cycle-43/gate.json) |
| [44](cycle-44/scan.json) | slugify | [rejected](cycle-44/verification.json) | [skipped](cycle-44/gate.json) |

## Morning handoff

The retry-policy patch copies defaults before applying overrides. It passed all six fresh retests in cycle 1. Ten subsequent cycles reused that verification. The published patch matches [target PR #1 at `fc5de14`](https://github.com/sanjucoder-96/flake-watch-night-target/pull/1/commits/fc5de14f6ee810061212024260465aad04283261).

GitHub reported no SonarQube check for that revision at audit time. Ten polls ended pending and one cycle recorded a non-JSON response while checking the gate. The candidate stayed on its PR branch. The target's staging and main tips stayed at `9cd7a5a` and `e0e8774`, respectively. The semver, Day.js and slugify cycles produced no verified fixes.

## Audit and scope

Run `npm run verify -- night-live-20261222-020547` from the repository root to check the published [event timeline](events.jsonl). See the [audit totals](audit-summary.json).
The export retains timestamps, scan matrices, repair decisions, verified patches and gate metadata. It excludes raw agent text, runtime paths and checkpoints.

The log records local wall-clock timestamps. The continuity audit checks their ordering, elapsed time and gaps. GitHub independently provides the PR commit and its visible SonarQube checks.

The earlier `rotating-retry` evidence is a separate run.
