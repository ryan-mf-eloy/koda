# Logic phase handoff (2026-12-16)

## State of the working branch

M4 is open. The next step is the [exit gate](m4-work-breakdown.md#52-exit-gate)
on a clean candidate. The [scope](m4-work-breakdown.md), [brief](m4-team-brief.md)
and [evidence index](m4-acceptance-evidence.md) describe the 0.5.0 change.
The last milestone that passed its gate is M3. Keep the three reviews and their
evidence together. Do not start another review round for M4.

- [Round 1](adversarial-m4-round1.md) reported 2 blockers, 27 major and 7 minor
  findings. [Round 2](adversarial-m4-round2.md) reported 2 blockers, 16 major
  and 4 minor findings. [Round 3](adversarial-m4-round3.md) considered blockers
  only. Its single finding was repeat billing by changes to the other reader.
  R546 has a failing composed reproduction, 180 focused passes and 221
  passes with the recovery and renderer suites on integration.
- `ad250b5a` passed one complete local check with 5,990 tests and 17 skips.
  The 293 decisions between R243 and R548 include numbering gaps where no change
  consumed a reserved identifier. ADRs 0028 through 0052 record design decisions.
- The next integration, `d31aad68`, passed 5,992 tests with 17 skips.
  R547 checks both artifact host actions and R548 replaces an old folder
  after a selection change. See [the permitted paths](m4-acceptance-evidence.md#permitted-paths-outside-the-headless-matrix)
  for the 25 paths whose headless contract lacked successful output on at least one side.
- The 90 added procedures bring the test inventory to 306. Three test-only
  procedures are excluded from production. Both M3 storage gaps have composed
  handlers. Re-run both contract legs and count the paths with actual success,
  typed refusal only and missing outcomes separately. The [M4 evidence index](m4-acceptance-evidence.md)
  identifies the host and platform variants.
- L30 classifies 23 of 32 stores, including 14 UI or device rows. The legacy
  read limit is 50 calls. The report names 610 of 1,360 criteria, including
  the 186 assigned to M4 and the L30 AC 27 simulated PWA case. Two are manual.
  The remaining 748 have primary owners. M5 has 96, M6 has 105, M7 has 208,
  M8 has 33, M9 has 46, M10 has 206 and M11 has 54. There are 99 unrecorded
  verification references, including 71 for M5, nine for M6, four for M8 and
  15 for M10. An owner assignment does not satisfy a criterion.
- See the [measurements](../testing/verify-log.md#m4) and [frame isolation](../testing/frame-isolation.md).
  The E5 worker exceeds the memory allowance. Linux had slow writes during
  ingestion. Quoting a large paid rebuild no longer counts tokens in a write
  transaction, but still uses synchronous CPU. M11 must profile all three.
  M8 and M11 own the joint B14 workload. Keep remaining device and account
  requirements in the [manual checklist](../testing/manual-checklist.md).

### Integration evidence

- [CI on 03c03200](https://github.com/ryan-mf-eloy/koda/actions/runs/49820923646)
  failed the manual compaction setup, the Ubuntu profile photo scenario and the Windows
  drive move while watched. R523 changes the simulated input accounting. R529 separates
  photo persistence from the decoded preview. R530 disconnects a drive only after the
  old native watcher closes. The [contract rerun](https://github.com/ryan-mf-eloy/koda/actions/runs/49829680067)
  passed. The next push cancelled outstanding jobs. Check the same cases again
  on all candidate jobs.
- [CI on dedaba7e](https://github.com/ryan-mf-eloy/koda/actions/runs/49833221384)
  stopped on Ubuntu during the formatting check for both portable import suites.
  No sandbox report existed on that runner. The full local format check and the
  two suites passed again after whitespace normalization. Verify the sandbox in CI.
- [CI on a8208c02](https://github.com/ryan-mf-eloy/koda/actions/runs/49836282094)
  reached the web wizard. The test tried to select a file before clicking Add files. The updated flow clicks
  the action and checks the selection. The focused wizard and edit scenarios passed.
  [CI on 0af05ae6](https://github.com/ryan-mf-eloy/koda/actions/runs/49841501571)
  passed on Windows, macOS and contract. Ubuntu stopped at a formatting check
  corrected in `53ddbb29`. A clean Linux VM with Xvfb and confinement passed
  the profile photo flow on `415a8544`. Keep checking the Ubuntu job independently.
- [CI on 415a8544](https://github.com/ryan-mf-eloy/koda/actions/runs/49845883784)
  passed Windows and contract. macOS did not obtain a runner. The Ubuntu
  photo test still failed. The next local candidate, `1572effc`, passed
  5,992 tests three times with 17 skips, 149 browser cases and 46 Electron
  cases on Debian. Ubuntu 26.04.1 reproduced a Core restart with the same
  native codec. R549 and R550 add desktop coverage and isolate the Linux
  worker from the GLib conflict. See the [image checks](../testing/verify-log.md#linux-desktop-images-2026-12-16).
- `edb5dce5` passed the 48 desktop cases on both Debian and Ubuntu arm64.
  An extra glyph check failed despite the correct dimensions and transparency.
  R551 preserves SVG labels and inline artwork. Run the full gate again on
  the new revision. Earlier passes do not establish the new result.
- Continue with the [M4 gate](m4-work-breakdown.md#52-exit-gate). Keep the headless
  transport, preview protocol checks and desktop isolation. Recheck every outcome on
  the candidate before recording a close.

## M3 baseline

- M0–M3 closed (4/12). See [the M3 exit gate](m3-work-breakdown.md#52-exit-gate),
  [the final review](adversarial-m3-round3.md) and [CI for 42aa80b6](https://github.com/ryan-mf-eloy/koda/actions/runs/49726129706).
  At `42aa80b6`, three consecutive local checks each passed 4793 tests with 13 skips.
  Browser tests passed 149 cases, Electron passed 30. All four CI jobs passed.
  The first reviews covered the [engine](adversarial-m3-code-engine.md),
  [renderer](adversarial-m3-code-renderer.md), [guardrails](adversarial-m3-code-guardrails.md)
  and [tools](adversarial-m3-code-tools.md). The second reviews paired the
  [engine and renderer](adversarial-m3-round2-engine-renderer.md) and
  [guardrails and tools](adversarial-m3-round2-guardrails-tools.md).
  No additional adversarial rounds remain for M3.
- The patch directories are historical inputs. All four series are applied in order.
  See [the fix reports](m3-fix-reports/). Never apply them again. The original baseline
  `0146a070` passed 4,039 tests with 10 skips and one local time zone failure.
- Test contract 0.4.0 has 216 procedures. Real and mock each serve 214. Production
  excludes three test procedures. The CI contract job skipped the PWA and four sandbox
  cases. The combined run passed 314 in both the Linux sandbox VM and macOS, with
  only the PWA skipped. The combined matrix validated successes on 201 paths
  and typed responses on all 214 active paths. M4 owns `storage.importAgents` and
  `storage.recount`.
- L30 §5.9 accounts for 22/32 rows. Fourteen are UI or device state, eight are migrated
  Core or mixed rows. Outstanding rows by milestone are M4 (9), M5 (17), M6 (14, 15, 29),
  M7 (11, 16, 25, 27) and M8 (19).
- Named-criterion floor 423/1,360. Two more are manual. No deferral excuses an
  uncovered criterion. Strict coverage still needs 935 test identifiers and 100
  verification references. The working inventory below assigns each missing identifier
  once to its main implementation milestone. It does not remove the later variants
  of already named criteria or change the exit gates.
- M4 has 186 missing identifiers. M5 has 96, M6 has 105, M7 has 208, M8 has 33,
  M9 has 46, M10 has 207 and M11 has 54.

## M3 verification log

The [CI run](https://github.com/ryan-mf-eloy/koda/actions/runs/49726129706) recorded
4,803 tests passed and three skipped on Linux, 4,793 and 13 on macOS, and 4,724 and 81
on Windows. Both POSIX runners reported that the real sandbox ran. The optional
provider smoke was skipped. The Linux browser and Electron steps passed 149 and 30 cases.

- The four CI jobs passed for `947db410`. The optional provider smoke did not run.
- Series 1 of 4 (`tools`) through `d3dcea6b` passed `pnpm typecheck` and `pnpm check` on macOS
  with 4,116 passes and 10 skips. Formatting passed on all 131 changed files. See
  [the tools report](m3-fix-reports/round2-tools.md) and R130–R169. This includes N7–N9, N13–N15
  and N18. The four CI jobs passed for `79a5b8d6`.
- Series 2 of 4 (`guardrails`) through `9611af28` passed `pnpm typecheck` and `pnpm check`
  with 4,365 passes and 11 skips and an active real sandbox on macOS. Formatting passed. The
  real pipeline now audits allow, ask and deny before dispatch. See
  [the guardrails report](m3-fix-reports/round2-guardrails.md), R170–R182 and ADRs 0007–0009.
- The follow-up CI run for `0626ebe2` passed Windows and macOS. Linux ran the sandbox
  suite but failed the running-shell and concurrent-stream checks. The contract listener
  lost a port between discovery and bind. The listener now binds port zero directly.
- Series 3 of 4 (`engine`) through `58f31886` passed `pnpm typecheck` and `pnpm check` on
  macOS with 4,510 passes and 11 skips. Merge `0caad54a` has the identical tree. The real
  contract run during integration passed 195 cases and skipped 30 before mock integration.
  See the [engine report](m3-fix-reports/round2-engine.md), R183–R201 and ADRs 0010–0014.
- Series 4 of 4 (`renderer`) includes all seven patches and the updated contract matrix.
  The previous CI at `c1e03ca9` passed both Windows and macOS. Linux failed the second
  desktop launch. The separate contract job expected live output after a denial. Both
  failures reproduced and passed locally after repair. See
  [the renderer report](m3-fix-reports/round2-renderer.md), ADRs 0015–0022 and R202–R230.
  The macOS check at `8dcf5641` passed 4,750 tests and skipped 13.
- `356131dc` and `5a13b11e` each passed the full check on macOS with 4,754 passes and
  13 skips. R231 covers ignore-file review and R232 covers the shared cost calculator.
- S1, S2, S2a, S3 and S14 ran over the headless test transport. L06 AC 64 and 70
  have composed tests. See R233–R242, the [verification log](../testing/verify-log.md#m3)
  and ADRs 0024–0026. The Windows restore test now observes dispatch before advancing
  the injected clock. It reproduced the original failure with a delayed read.
  The Linux test also exposed stale run counts at quit. See R241 and ADR 0026 for the
  private activity query and fallback. R242 covers approval delivery on close and
  completion of the approved work before the test requests a separate application quit.
  Keep the confirmation and delivery cases separate. The [CPU diagnostic](../testing/verify-log.md#l06-ac-32-cpu-diagnostic)
  had one Linux result above the target. Full B14 timing needs M4 and M8.
- M10 owns the listening
  server case of L01 AC 7 and the SSH variant of L08 AC 13. M11 owns L03 AC 39,
  native path verification, installed protocol delivery,
  CPU and B14, worker offloading, Windows Job Objects and real-machine release checks.
  A real-provider conversation needs a key through the secure form. Never use ordinary chat.
- A confined job can create new Git metadata visible to external programs before
  reconciliation. The instruction review quarantines new content for Koda readers.
  L29 covers restrictive Ubuntu AppArmor policies. Only Linux has the loopback
  exception in `web_fetch`.

## Rules that keep applying

Branch `claude/wizardly-archimedes-6qmdw3` only, no PR unless asked, no force-push. Nothing the owner
asked for may be removed or limited. Honest numbers (unknown is a valid value). Failing test before
each fix. Machine is memory-constrained: at most about four agents, one heavy command at a time.
Replies to the owner in Brazilian Portuguese, with progress in numbers.
