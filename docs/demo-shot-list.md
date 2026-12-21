# Demo shot list, 3 minutes or less

The rules ask for a video of 3 minutes or less that shows Tirion, the agents running and the pull-the-plug test. "Faked logs, staged demos or recycled projects mean disqualification."

So every shot below is a recording of something that really ran. Record it in your own voice. The v0.1 video used a synthetic voice.

## Shots

| Time | Shot | Show | Say, in your own words |
| --- | --- | --- | --- |
| 0:00–0:12 | Hook | The published morning report, top section: Overnight and Needs you. | Some tests pass alone and fail after another test. Flake Watch finds them at night, Tirion fixes them, and nothing merges until SonarQube passes. This is last night's report. |
| 0:12–0:40 | Built with Tirion | Your recording of one prompt from [tirion-prompts.md](tirion-prompts.md): you paste the prompt, Tirion edits, Vortex analyzes, `npm test` passes. Then the pull request with a passing SonarCloud check, and the merge. Label any speed-up on screen, for example "4× speed". | I built the new parts in Tirion with Vortex on. Every change went through a pull request and merged only after SonarQube passed. Add one sentence about a SonarQube finding that Tirion fixed, if that happened. |
| 0:40–1:25 | The night | `npm run status -- night-v02`. Then the report for one failure: the red order matrix, Tirion's attempt with its tools and final answer, every order green after the fix. Then its pull request on GitHub: SonarCloud check passed, merged into `night-shift/staging`, `main` untouched. | Name the roles. The scanner proves the failure twice. The triage agent reads it. Tirion, supervised by Omega, writes the fix in a sealed copy. The verifier reruns every order. The gatekeeper opens the pull request and waits for SonarQube. Show a handoff only if one really happened that night: the verifier or SonarQube sending a fix back to Tirion. |
| 1:25–2:15 | Pull the plug, live | `npm run demo:recovery -- plug-demo` in one take: `fix-running`, `Stopping PID … with SIGKILL`, `Restarting from: fix`, the restart stopping the Tirion process, attempt 1 abandoned, attempt 2 finished, `PASS`. Mark any cut in the waiting on screen. | I kill Flake Watch with SIGKILL while Tirion is writing. Tirion would keep editing on its own. The restart stops it, resumes Omega's workflow at the fix step, and doesn't repeat the scan. |
| 2:15–2:40 | Under the hood | One diagram: scan, triage, fix, verify, gate, handoff, with a checkpoint after each. Then a few lines of `checkpoint.json` and `events.jsonl` from the night. | Omega saves a checkpoint after every step, so finished work is never repeated after a restart. |
| 2:40–2:55 | Would a team leave it running? | The guardrails list from the README, and the Needs you list. | It never touches `main`. It shows its evidence, and it says what it could not fix. Then the repository link and who did what in the team. |

## Recording

- **Picture and text.** Record at 1080p. Use a terminal font of 18 pt or larger.
- **Privacy.** Turn off notifications, and close windows that show private information.
- **Tokens.** Never run `env`, `cat .env` or `echo $FLAKE_WATCH_GITHUB_TOKEN` on screen.
- **Honest edits.** Label every speed-up and cut. Keep any failure that really happened: the judges reward reports that are honest about failures.
- **Length.** Stay under 2:55, then upload the video wherever the WeMakeDevs project page asks for it.
