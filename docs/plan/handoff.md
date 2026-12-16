# Logic phase handoff (2026-12-16)

## State of the working branch

- M0–M2 closed (3/12). M3 had its final blocker review at `0a0d3f35`. Keep the gate in
  [the work breakdown](m3-work-breakdown.md#52-exit-gate) open until integration passes.
  The four first-round reports are `adversarial-m3-code-*.md`. The two second-round reports
  are `adversarial-m3-round2-*.md`. The [last review](adversarial-m3-round3.md) found one
  blocker. Its fix at `f45151b7` passed 162 Linux tests. No further review rounds remain.
- The patch directories are historical inputs. All four series are applied in order.
  See [the fix reports](m3-fix-reports/). Never apply them again. The original baseline
  `0146a070` passed 4,039 tests with 10 skips and one local time zone failure.
- At `82aee6ee`, contract 0.4.0 has 216 procedures. Real and mock implement 214 each,
  up from 210/212 and 137/212 respectively. M4 owns `storage.importAgents` and
  `storage.recount`. The matrix distinguishes 201 joint successes from 13 paths where
  at least one transport exercised only typed refusals.
- L30 §5.9 accounts for 22/32 rows. Fourteen are local UI or device state. Eight of
  eighteen Core or mixed rows are wired. Count the 53 production adapter calls separately.
  The named-criterion floor is 418/1,360 with two further manual cases. The strict check
  still has 940 missing criteria and 100 verification references without entries.

## Verification log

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
- Next run the integrated gate after the cloud cost cases and record the results. Reconcile the
  milestone table and §14 with that evidence before starting M4. L06 ACs 64 and 70
  have composed tests. M4 owns S14 and native search. M10 owns the SSH variant of
  L08 AC 13. M11 owns L03 AC 39, actual protocol registration, CPU and B14, worker
  offloading, Windows Job Objects and real-machine release checks. A real-provider
  conversation needs a key through the secure form. Do not use ordinary chat.
- A confined job can create new Git metadata visible to external programs before
  reconciliation. The instruction review quarantines new content for Koda readers.
  L29 covers restrictive Ubuntu AppArmor policies. Only Linux has the loopback
  exception in `web_fetch`.

## Rules that keep applying

Branch `claude/wizardly-archimedes-6qmdw3` only, no PR unless asked, no force-push. Nothing the owner
asked for may be removed or limited. Honest numbers (unknown is a valid value). Failing test before
each fix. Machine is memory-constrained: at most about four agents, one heavy command at a time.
Replies to the owner in Brazilian Portuguese, with progress in numbers.
