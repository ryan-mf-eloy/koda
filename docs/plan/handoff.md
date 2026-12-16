# Logic phase handoff (2026-12-16)

## State of the working branch

- `claude/wizardly-archimedes-6qmdw3` at baseline `0146a070`. M0–M2 closed (3/12).
  The M3 gate in `m3-work-breakdown.md` §5.2 is open. The two CI runs on the baseline
  gave different results. One passed all four jobs and the other did not complete macOS.
  Local macOS baseline `pnpm check` had 4,039 passes, 10 skips and a budget time zone failure.
- Contract 0.4.0 at baseline served 210/212 procedures on the real Core and 137/212 on the mock.
  `storage.importAgents` and `storage.recount` belong to M4.
- Four round-2 patch series were recovered from an interrupted review. The table below describes
  the starting point before verification. Integrate the series in order, updating this status as
  each passes its checks.
- M3 has used two of three adversarial rounds. Round 3 covers blockers only. If a blocker remains,
  keep the gate open, record options and a recommendation in `decisions-pending.md`, and continue
  only work independent of that decision.
- Round-1 and round-2 reports: `docs/plan/adversarial-m3-code-*.md`, `adversarial-m3-round2-*.md`.
  Round-1 fixer reports (with decisions in R-row form): `docs/plan/m3-fix-reports/`.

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
  lost a port between discovery and bind. Keep these checks open until a new CI run passes.
- Series 3 of 4 (`engine`) through `58f31886` passed `pnpm typecheck` and `pnpm check` on
  macOS with 4,510 passes and 11 skips. Merge `0caad54a` has the identical tree. The real
  contract run during integration passed 195 cases and skipped 30 before mock integration.
  See the [engine report](m3-fix-reports/round2-engine.md), R183–R201 and ADRs 0010–0014.
  Next apply the seven `renderer` patches, integrate the mock and rerun both contract legs.
- The coverage regression check is part of `pnpm check`. There are 407 of 1,360 numbered criteria
  with named tests, two additional manual entries and 951 missing. Strict `pnpm spec:coverage`
  still fails and 100 verification references lack an entry. The renderer contains 54 literal
  `useResource(` occurrences against a ceiling of 57. That count is independent of L30's 32 rows.
- The title scan at the baseline found tests for 381 of 1,360 numbered acceptance criteria.
  The eight extra numbered steps under L05 are manual instructions.

## The four patch series

`docs/plan/handoff-m3-round2/<name>/*.patch`, made with `git format-patch`. Apply each on a fresh
branch from the working branch, never directly on it:

```bash
git switch -c r2-<name> claude/wizardly-archimedes-6qmdw3
git am --3way docs/plan/handoff-m3-round2/<name>/*.patch
pnpm typecheck && pnpm check
```

The last patch of the `tools`, `guardrails` and `engine` series is a `wip` commit of uncommitted work:
**unverified, possibly not compiling**. The `engine` and `renderer` series were cut on `dcad34b`, before
the macOS/Windows path fix `477c1a3`: expect small conflicts, resolve keeping both sides.

Apply order: `tools` first, then `guardrails` (its decision-facts work reads the sealed exact args that
`tools` adds), then `engine`, then `renderer`. Re-run `pnpm check` after each; merge one at a time.

| Series       | Done in commits (by commit title; not verified)                                                                                                                                                                                                                                                                                | Still to do from round 2                                                                                                                                                                                                                                                                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tools`      | N7 replay the exact sealed args on Retry/`run_again`; round-1 #10 hung executor not overlapped. WIP: reader `missing`/`absent` for rows deleted after load (N9, `deleted.test.ts`), strict budget store, `guardrails.*`/`output_dir` covered reads (N8)                                                                        | finish and verify N8 (`agents.output_dir` covered and signed, tool-scope roots equal decide's roots), N9 for every covered table, tools #2 remainder, N15, N14, N18, #13 remainder                                                                                                                                                                                                        |
| `guardrails` | positive grammar for shell lines (N2, N5, N6, N10). WIP: decision facts built from the raw validated args (N1)                                                                                                                                                                                                                 | N1 finish (every path: first call, retry, `run_again`, rehydration, reattached approvals), N3 instruction/CI files written by a confined command (record, quarantine, one approval; never delete), N4 git escape through nested repos, N11 `delete` access in the contract and "Always allow" rules for deletes, N13, N16, N17 (`KODA_REQUIRE_SANDBOX=1` in CI), `matchEnv.home` realpath |
| `engine`     | N1 no call of a non-running run starts; N2 per-run controller for resumed calls; N3 fresh drive waits for `run_again`; N4 condition holds dwell with backoff. WIP: scheduler, `runner-holds`, budgets service (N5 in progress)                                                                                                 | N5 held budget evaluated at boot and each pass, day boundary by comparing the local day, real clear check; `request_secret` waits in `waiting_input`; N7 wall clock; history per step: stop/kill/quit mid-step and tool-phase blocks, no decision keys sent to the model; N8, N9, N13, N14                                                                                                |
| `renderer`   | unknown context usage on drafts; no invented "0 memories" on desktop; `ask_user` expiry clamp, drop notice, send on unload; image taint so "Always load from this host" works; contract cases for `tool.output`, `sessionTaint`, null `contextUsage`; `limit.reached` sentences; two tests rewritten to fail without their fix | its verification (`pnpm check`, `pnpm e2e`, `pnpm test:contract`) never finished                                                                                                                                                                                                                                                                                                          |

## Other open work for M3

1. Continue the decision register at R202. L06 AC 64 and 70 have composed recovery tests.
   Verify the expanded contract on both legs, including folder trust after a vault re-key.
   Complete the failed-start restore checks with simulated bridges and reconcile outstanding
   acceptance tests before the blocker review. The native Keychain and same-machine branch
   still belong to M11.
2. Revalidate §14 and the exit gate with current evidence, including web e2e
   against a real Core, macOS/Windows real-machine checks, real-provider chat (needs keys via the
   secure form), L06 AC 32 CPU and B14 measured-not-met (owner M11), `web_search` and S14 (M4).
3. The post-command review records instructions even in dependencies. External programs
   can observe new Git metadata before reconciliation and see instructions pending review.
   The `web_fetch` loopback exception remains Linux-only. Windows orphan process trees are
   tracked in M11. L29 now documents restrictive Ubuntu AppArmor policies.
4. Then M4 to M11 (`docs/plan/logic-phase.pt-BR.md` §5), one milestone at a time.

## Rules that keep applying

Branch `claude/wizardly-archimedes-6qmdw3` only, no PR unless asked, no force-push. Nothing the owner
asked for may be removed or limited. Honest numbers (unknown is a valid value). Failing test before
each fix. Machine is memory-constrained: at most about four agents, one heavy command at a time.
Replies to the owner in Brazilian Portuguese, with progress in numbers.
