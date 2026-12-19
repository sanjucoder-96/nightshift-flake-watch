# Flake Watch morning report

Shift rotating-retry started 2026-12-19T09:58:35.483Z.
Completed 2026-12-19T16:02:07.416Z.

[Interactive report](report.html) · [Run log](events.jsonl)

## Latest handoff · slugify

default.test.mjs failed twice after custom.test.mjs. Check the process-wide character map. Isolate the extension in another process or use a fresh module instance. No patch was created.

Reproduced twice · `custom.test.mjs` → `default.test.mjs`

SonarQube · 74a96646664cb2ea33665e1debf8ad52b28e36dd · OK

| Scan | Suite | Orders | Confirmed | Intermittent | Decision |
| --- | --- | ---: | ---: | ---: | --- |
| [1](cycle-1/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-1/verification.json) |
| [2](cycle-2/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-2/verification.json) |
| [3](cycle-3/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-3/verification.json) |
| [4](cycle-4/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-4/verification.json) |
| [5](cycle-5/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-5/verification.json) |
| [6](cycle-6/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-6/verification.json) |
| [7](cycle-7/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-7/verification.json) |
| [8](cycle-8/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-8/verification.json) |
| [9](cycle-9/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-9/verification.json) |
| [10](cycle-10/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-10/verification.json) |
| [11](cycle-11/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-11/verification.json) |
| [12](cycle-12/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-12/verification.json) |
| [13](cycle-13/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-13/verification.json) |
| [14](cycle-14/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-14/verification.json) |
| [15](cycle-15/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-15/verification.json) |
| [16](cycle-16/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-16/verification.json) |
| [17](cycle-17/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-17/verification.json) |
| [18](cycle-18/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-18/verification.json) |
| [19](cycle-19/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-19/verification.json) |
| [20](cycle-20/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-20/verification.json) |
| [21](cycle-21/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-21/verification.json) |
| [22](cycle-22/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-22/verification.json) |
| [23](cycle-23/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-23/verification.json) |
| [24](cycle-24/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-24/verification.json) |
| [25](cycle-25/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-25/verification.json) |
| [26](cycle-26/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-26/verification.json) |
| [27](cycle-27/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-27/verification.json) |
| [28](cycle-28/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-28/verification.json) |
| [29](cycle-29/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-29/verification.json) |
| [30](cycle-30/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-30/verification.json) |
| [31](cycle-31/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-31/verification.json) |
| [32](cycle-32/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-32/verification.json) |
| [33](cycle-33/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-33/verification.json) |
| [34](cycle-34/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-34/verification.json) |
| [35](cycle-35/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-35/verification.json) |
| [36](cycle-36/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-36/verification.json) |
| [37](cycle-37/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-37/verification.json) |
| [38](cycle-38/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-38/verification.json) |
| [39](cycle-39/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-39/verification.json) |
| [40](cycle-40/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-40/verification.json) |
| [41](cycle-41/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-41/verification.json) |
| [42](cycle-42/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-42/verification.json) |
| [43](cycle-43/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-43/verification.json) |
| [44](cycle-44/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-44/verification.json) |
| [45](cycle-45/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-45/verification.json) |
| [46](cycle-46/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-46/verification.json) |
| [47](cycle-47/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-47/verification.json) |
| [48](cycle-48/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-48/verification.json) |
| [49](cycle-49/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-49/verification.json) |
| [50](cycle-50/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-50/verification.json) |
| [51](cycle-51/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-51/verification.json) |
| [52](cycle-52/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-52/verification.json) |
| [53](cycle-53/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-53/verification.json) |
| [54](cycle-54/scan.json) | fixture | 6 | 4 | 0 | [needs-review](cycle-54/verification.json) |
| [55](cycle-55/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-55/verification.json) |
| [56](cycle-56/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-56/verification.json) |
| [57](cycle-57/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-57/verification.json) |
| [58](cycle-58/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-58/verification.json) |
| [59](cycle-59/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-59/verification.json) |
| [60](cycle-60/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-60/verification.json) |
| [61](cycle-61/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-61/verification.json) |
| [62](cycle-62/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-62/verification.json) |
| [63](cycle-63/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-63/verification.json) |
| [64](cycle-64/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-64/verification.json) |
| [65](cycle-65/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-65/verification.json) |
| [66](cycle-66/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-66/verification.json) |
| [67](cycle-67/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-67/verification.json) |
| [68](cycle-68/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-68/verification.json) |
| [69](cycle-69/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-69/verification.json) |
| [70](cycle-70/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-70/verification.json) |
| [71](cycle-71/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-71/verification.json) |
| [72](cycle-72/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-72/verification.json) |
| [73](cycle-73/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-73/verification.json) |
| [74](cycle-74/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-74/verification.json) |
| [75](cycle-75/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-75/verification.json) |
| [76](cycle-76/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-76/verification.json) |
| [77](cycle-77/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-77/verification.json) |
| [78](cycle-78/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-78/verification.json) |
| [79](cycle-79/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-79/verification.json) |
| [80](cycle-80/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-80/verification.json) |
| [81](cycle-81/scan.json) | semver | 12 | 2 | 0 | [verified](cycle-81/verification.json) |
| [82](cycle-82/scan.json) | fixture | 6 | 4 | 0 | [verified](cycle-82/verification.json) |
| [83](cycle-83/scan.json) | dayjs | 6 | 1 | 0 | [needs-review](cycle-83/verification.json) |
| [84](cycle-84/scan.json) | slugify | 6 | 1 | 0 | [needs-review](cycle-84/verification.json) |
