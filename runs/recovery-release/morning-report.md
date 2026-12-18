# Flake Watch morning report

Shift recovery-release started 2026-12-18T13:22:36.311Z.
Completed 2026-12-18T13:24:56.694Z.

[Interactive report](report.html) · [Run log](events.jsonl)

## Latest handoff

The patch was tested on a disposable copy. The source is unchanged. Check that callers do not rely on mutating the original object.

Reproduced twice · `fastMode` → `bulkMode`

All 6 ordered pairs passed on the patched copy.

SonarQube · d36fd206f0792bbc5dba6d161eb719d44b8b66da · OK

[Review the candidate patch](cycle-1/candidate.patch)

| Scan | Orders | Confirmed | Intermittent | Repair |
| --- | ---: | ---: | ---: | --- |
| [1](cycle-1/scan.json) | 6 | 4 | 0 | verified |
