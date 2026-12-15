# M3 handoff: where the work stopped (2026-12-15)

Four fixer agents of adversarial **round 2** stopped on a usage limit (resets 2026-12-16 06:00 UTC)
before reporting. Their work was never reviewed, merged or fully verified. It is preserved here as
patch series so it survives the container. Nothing from it is in the product code of this branch.

## State of the working branch

- Branch `claude/wizardly-archimedes-6qmdw3`. Everything merged so far is verified: `pnpm check`
  green (about 4,040 tests) and **CI green on Linux, macOS, Windows and contract** at `84f19af`.
- Closed milestones: M0, M1, M2 (3 of 12). **M3 is not closed**: round 2 left open items (below), and
  the "M3 fechado" section in `docs/plan/logic-phase.pt-BR.md` was written too early and must be
  corrected (the exit gate in `docs/plan/m3-work-breakdown.md` §5.2 is not met).
- Adversarial rounds used for M3: 2 of the 3 allowed. After the round-2 fixes land, run round 3 on
  the blockers only. If it still finds a blocker, stop and ask the owner (their rule).
- Round-1 and round-2 reports: `docs/plan/adversarial-m3-code-*.md`, `adversarial-m3-round2-*.md`.
  Round-1 fixer reports (with decisions in R-row form): `docs/plan/m3-fix-reports/`.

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
the macOS/Windows path fix `477c1a3`: expect small conflicts, resolve keeping both sides. The same
branches still exist in this container as `worktree-agent-<id>` under `.claude/worktrees/`
(ids `a3fde5848c88b0e41` tools, `aaff4407b5213ee1f` guardrails, `af2d30cb353e4b455` engine,
`a42debb77ff89d2f6` renderer) if the container is still alive.

Apply order: `tools` first, then `guardrails` (its decision-facts work reads the sealed exact args that
`tools` adds), then `engine`, then `renderer`. Re-run `pnpm check` after each; merge one at a time.

| Series       | Done in commits (by commit title; not verified)                                                                                                                                                                                                                                                                                | Still to do from round 2                                                                                                                                                                                                                                                                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tools`      | N7 replay the exact sealed args on Retry/`run_again`; round-1 #10 hung executor not overlapped. WIP: reader `missing`/`absent` for rows deleted after load (N9, `deleted.test.ts`), strict budget store, `guardrails.*`/`output_dir` covered reads (N8)                                                                        | finish and verify N8 (`agents.output_dir` covered and signed, tool-scope roots equal decide's roots), N9 for every covered table, tools #2 remainder, N15, N14, N18, #13 remainder                                                                                                                                                                                                        |
| `guardrails` | positive grammar for shell lines (N2, N5, N6, N10). WIP: decision facts built from the raw validated args (N1)                                                                                                                                                                                                                 | N1 finish (every path: first call, retry, `run_again`, rehydration, reattached approvals), N3 instruction/CI files written by a confined command (record, quarantine, one approval; never delete), N4 git escape through nested repos, N11 `delete` access in the contract and "Always allow" rules for deletes, N13, N16, N17 (`KODA_REQUIRE_SANDBOX=1` in CI), `matchEnv.home` realpath |
| `engine`     | N1 no call of a non-running run starts; N2 per-run controller for resumed calls; N3 fresh drive waits for `run_again`; N4 condition holds dwell with backoff. WIP: scheduler, `runner-holds`, budgets service (N5 in progress)                                                                                                 | N5 held budget evaluated at boot and each pass, day boundary by comparing the local day, real clear check; `request_secret` waits in `waiting_input`; N7 wall clock; history per step: stop/kill/quit mid-step and tool-phase blocks, no decision keys sent to the model; N8, N9, N13, N14                                                                                                |
| `renderer`   | unknown context usage on drafts; no invented "0 memories" on desktop; `ask_user` expiry clamp, drop notice, send on unload; image taint so "Always load from this host" works; contract cases for `tool.output`, `sessionTaint`, null `contextUsage`; `limit.reached` sentences; two tests rewritten to fail without their fix | its verification (`pnpm check`, `pnpm e2e`, `pnpm test:contract`) never finished                                                                                                                                                                                                                                                                                                          |

## Other open work for M3

1. Record every fixer decision as R-rows in `docs/spec/logic/RECONCILIATION.md` (R130 onward): they are
   listed in `docs/plan/m3-fix-reports/*.md` and will be in each round-2 fixer's report.
2. Correct the "M3 fechado" section and the exit-gate ticks; keep the open items honest: web e2e
   against a real Core, macOS/Windows real-machine checks, real-provider chat (needs keys via the
   secure form), L06 AC 32 CPU and B14 measured-not-met (owner M11), `web_search` and S14 (M4).
3. Open residuals the audits named: Linux brief windows for git redirect files and nested instruction
   files, a repository created inside a write root, the `web_fetch` loopback exception only on Linux,
   Windows orphan process trees (M11), sandbox unavailable on Ubuntu with a restrictive AppArmor policy
   (L29 must document the fix).
4. Then M4 to M11 (`docs/plan/logic-phase.pt-BR.md` §5), one milestone at a time.

## Rules that keep applying

Branch `claude/wizardly-archimedes-6qmdw3` only, no PR unless asked, no force-push. Nothing the owner
asked for may be removed or limited. Honest numbers (unknown is a valid value). Failing test before
each fix. Machine is memory-constrained: at most about four agents, one heavy command at a time.
Replies to the owner in Brazilian Portuguese, with progress in numbers.
