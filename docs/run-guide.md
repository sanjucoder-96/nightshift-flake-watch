# Night Shift run guide for v0.2.2

Submissions close on **Wednesday 23 December 2026 at 11:59 PM IST**. Aim to submit by 6 PM IST that day. All times here are IST.

## Plan

| When | What |
| --- | --- |
| Monday 21 December | Steps 1 to 3: put v0.2.2 on `main`, make the night repository, check everything. Start the six-hour night (step 4) the same evening if every check passed. |
| Tuesday 22 December | Build [prompts A to C](tirion-prompts.md) in Tirion, one pull request each. Commit the night's run (step 5). If Monday's night failed, run it tonight. |
| Wednesday 23 December | Publish the morning report, record the demo, then go through the [submission checklist](#submission-checklist). |

Run one six-hour night if you can. A second night reuses the first night's pull requests, so its log shows less new work.

## 1. Put v0.2.2 on main through a pull request

v0.2.2 includes the v0.2.1 changes and fixes the five follow-up findings. One patch takes `main` from v0.1 to v0.2.2.

```sh
cd nightshift-flake-watch                 # your clone
git switch main && git pull
git log -1 --format=%h                    # the patch was made against 55fe9fd
git switch -c v0.2.2
git apply --index /path/to/flake-watch-v0.2.2.patch
npm ci
npm test                                  # 81 tests pass
git commit -m "Verify candidate contents and restrict automated merges to staging"
git push -u origin v0.2.2
```

If `main` has moved past `55fe9fd`, apply with `git apply --3way --index` instead. If you already have a branch with v0.2.1 applied, apply `flake-watch-v0.2.1-to-v0.2.2.patch` on top of it instead.

Open a pull request into `main` and wait for two checks: **Checks** and **SonarCloud Code Analysis**.

- **If SonarQube reports issues,** fix them in Tirion, as described under ["For each prompt"](tirion-prompts.md#for-each-prompt). That is real Tirion work on SonarQube findings.
- **If the gate fails only on security hotspots,** open each one in SonarQube and read it. Mark it Safe, with a one-line reason, only when it is safe.
- **Never change or weaken the quality gate.** The rules forbid it.

Merge when both checks pass. Then check on the SonarQube dashboard that `main` passes.

## 2. Make the night repository

Flake Watch's own tests need the example bugs, so the night opens its pull requests in a separate repository.

```sh
npm run make:target -- ../flake-watch-night-target
cd ../flake-watch-night-target
npm install
git init -b main
git add .
git commit -m "Night target for Flake Watch"
```

1. **Create the repository.** On GitHub, create an empty public repository named `flake-watch-night-target`. Don't add a README or a license: the folder has both. Push to it:
   ```sh
   git remote add origin https://github.com/<you>/flake-watch-night-target.git
   git push -u origin main
   ```
2. **Import it in SonarQube Cloud.** Choose "Analyze new project", in the same organization as Flake Watch so the event's gate applies, and use automatic analysis. Wait for the first analysis of `main`, then copy the project key, for example `<you>_flake-watch-night-target`.
3. **Create a fine-grained token.** Go to GitHub, then Settings, Developer settings, Personal access tokens, Fine-grained tokens:
   - **Expiration:** 7 days.
   - **Repository access:** only `flake-watch-night-target`.
   - **Permissions:** Contents read and write, Pull requests read and write, and Checks read if the page offers it. The repository is public, so its checks are readable either way.

## 3. Check everything before the night

Copy `.env.example` to `.env` in the Flake Watch folder and fill it in. `.env` is ignored by Git, so it is never committed.

| Setting | Value |
| --- | --- |
| `FLAKE_WATCH_GITHUB_REPO` | `<you>/flake-watch-night-target` |
| `FLAKE_WATCH_GITHUB_TOKEN` | the token from step 2 |
| `FLAKE_WATCH_GIT_NAME` | your Git display name |
| `FLAKE_WATCH_GIT_EMAIL` | your GitHub noreply address from Settings → Emails |
| `SONAR_PROJECT_KEY` | the night repository's key |
| `FLAKE_WATCH_REPO_ROOT` | the full path to `flake-watch-night-target` |
| Model and `TIRION_*` lines | as in the README |

Set both identity fields before publishing to keep your primary email private. Flake Watch then sets both author and committer for fixes and staging merges. Staging keeps unrelated changes and holds conflicting edits for review. With both fields empty GitHub chooses the identity and may publish your primary email.

Load it into each terminal you use:

```sh
set -a; . ./.env; set +a
T="$FLAKE_WATCH_REPO_ROOT"
```

Start the model server in its own terminal (README, step 1). Then:

```sh
npm run check:tirion                      # PASS
FLAKE_WATCH_MERGE=off npm run shift -- --id smoke-v022 --minutes 0 --fixture "$T/fixture"
npm run status -- smoke-v022
```

The smoke shift is the first live test of the pull request gate. On GitHub you should see:

- a pull request titled `Flake Watch: <test> fails after <test> in fixture`, with a passing **SonarCloud Code Analysis** check
- a `passed` gate with no merge request sent to GitHub and no change to `night-shift/staging` during the smoke shift
- `main` unchanged

Flake Watch counts only SonarQube's analysis of that pull request at that exact commit. If `npm run status -- smoke-v022` shows the gate as `pending` while the pull request already shows a passing check, open `runs/smoke-v022/report.html`: the gate section gives the reason. If it says "A branch analysis does not count", open the check's **Details** link on GitHub. The link should end in `pullRequest=<number>`. If it doesn't, don't start the night.

If anything fails, stop and fix it before the night: paste the error into Tirion.

Leave the smoke shift's pull request open. The night reuses it for the same failure.

Inspect the pull request before the drills. The gate drill can merge into staging when your .env enables merging.

```sh
npm run demo:recovery -- plug-fix         # PASS
npm run demo:recovery -- plug-gate --at gate --fixture "$T/fixture"   # PASS
```

The two drills print `PASS: restart finished the shift without repeating the saved scan`. The first one never touches GitHub, because Flake Watch's own `fixture` is outside the night repository.

## 4. The six-hour night

Prepare the machine:

- **Keep it awake.** Plug it in and turn off sleep. On macOS, put `caffeinate -dims` in front of the command. On Linux, put `systemd-inhibit --what=idle:sleep:handle-lid-switch` in front of it.
- **Use tmux,** so closing a window doesn't stop the night: `tmux new -s night`.
- **Optional: let judges read Omega's records.** Run `export OMEGA_STORE_ENCRYPTION=off` first. Omega's subagent records in the run folder are then plain JSON. They hold the prompts, Tirion's output and local paths, but no tokens.

Start the night:

```sh
set -a; . ./.env; set +a; T="$FLAKE_WATCH_REPO_ROOT"
npm run shift -- --id night-v02 --fixture "$T/fixture" --fixture "$T/examples/semver" --fixture "$T/examples/dayjs" --fixture "$T/examples/slugify"
```

Watch from a second tmux window with `npm run status -- night-v02 --watch`.

Don't touch the machine, the night repository or `main` until the night ends. The rules ask for an unattended run. If the machine crashes, restart the same command with the same ID. Omega resumes from the last checkpoint, but then say in the README that the night was restarted.

## 5. After the night

```sh
npm run verify -- night-v02
```

1. **Read the report.** Open `runs/night-v02/report.html`.
2. **Check GitHub.** Look at the night repository's pull requests and the `night-shift/staging` branch.
3. **Commit the run through a pull request.** The `runs/` folder is ignored by Git, so add the run with `-f`:
   ```sh
   git switch main && git pull
   git switch -c night-v02-evidence
   git add -f runs/night-v02
   git commit -m "Six-hour v0.2 night shift: log and morning report"
   git push -u origin night-v02-evidence
   ```
   Before you push, search the folder for your token: `grep -r "github_pat_" runs/night-v02` must print nothing. Merge after the gate passes.
4. **Add the numbers to the README.** Ask Tirion to add a short "Six-hour v0.2 night" section with the real numbers from `npm run verify` and the report, and links to the pull requests in the night repository. Check every number yourself. Send it through the same pull request gate.
5. **Publish the report.** After [prompt B](tirion-prompts.md#prompt-b-a-morning-report-anyone-can-open) is merged, run `npm run publish:report -- night-v02 --url https://<you>.github.io/nightshift-flake-watch/nights/night-v02/` and turn on GitHub Pages: main branch, `/docs` folder.

## Submission checklist

**Repository**

- [ ] The repository is public, with a license and a README, and no secrets: `.env` and tokens never committed.
- [ ] `main` passes the event's SonarQube quality gate, and the gate is unchanged.
- [ ] The README's Build tools section names every AI tool used. Check the disclosure requirements for AI-assisted work on v0.1 and v0.2.2 before submission. Claude is already listed for v0.2 and v0.2.1.
- [ ] The README lists the team, and what each person did.

**Tirion and Omega**

- [ ] v0.2.2 was merged through a pull request with a passing gate.
- [ ] Prompts A to C were built in Tirion and merged through gated pull requests, as many as you finished.
- [ ] The Tirion session exports are in `docs/tirion-sessions/`.
- [ ] The six-hour v0.2 log is committed in `runs/night-v02/`, and `npm run verify -- night-v02` passes.
- [ ] Both drills pass on the final commit of `main`. Judges rerun the pull-the-plug test, and `node --test test/recovery.test.mjs` lets them do it without a model.

**Demo and morning report**

- [ ] The demo is 3 minutes or less, in your own voice, and shows Tirion, the agents running and the pull-the-plug test. Follow [the shot list](demo-shot-list.md).
- [ ] The video is uploaded, and its link is in the README.
- [ ] The morning report is published, and its link is in the README, for the Best Morning Report bonus.

**WeMakeDevs project page**

- [ ] Add the repository link, the SonarQube project link and the demo video link.
- [ ] Fill in the feedback form.
- [ ] Posts on X and LinkedIn that tag Sonar, Future AGI and WeMakeDevs, with their links on the project page.
- [ ] Star `future-agi/omega` on GitHub.
- [ ] Submitted before 23 December, 11:59 PM IST.

**After the event**

- [ ] Delete the fine-grained token.
