# Owed by coordinator after M1 packages (collected from reports)

## P5 (merged)

- host-bridge: os.getLoginItem -> {openAtLogin} (L26 AC 29, §5.7)
- AppAboutFullSchema: commit/buildDate nullable (honest unknown)
- AC 28 move half: L10 port to relocate agent folders + input to request move
- L02 §2.2 kernel_meta keys: settings.firstRunLocale, settings.legacyReview
- compose: swap NO_AGENTS / NO_CONVERSATIONS placeholders for P4/P6 ports
- strings (R2): settings.chooseFolder.{workspace,worktrees,projects}; reason texts for settings.invalid_value {system,data_dir,agent_folder,not_writable,root}, settings.precondition {runs_active,login_item}

## P6

- P1/compose: guards.accessLoader for conversations.update -> engine.updateAccessRow(input.id)
- compose: real AgentDirectory into createConversations; register agents SearchSource before search.start(); real Jobs (kind conversations.purge)
- follow-ups: DM title doesn't follow agent rename; snooze cap at approval expiry (M3/M7); inbox retention prune (M7)

## P4

- guards.accessLoader holds a single loader -> per-path dispatcher (agents.update, conversations.update)
- agents.create / onboarding.createTeam idempotency in-memory -> durable store (P1)
- settingsOverDb writes workspace.leadAgentId directly -> settings port setter taking tx (P5)
- P6: openDm(agentId, principal) idempotent; deleteDms(agentId) needed
- no domain bus: agent.duplicated, template.saved, template.deleted not emitted
- templates.ts 286 lines (split)
- export/import stubs: ACs 18, 20, 32 deferred M4 (check breakdown said in scope!)

## P3

- DESIGN: restore/import/wipe apply at next Core start via koda.replace.json marker; P1 must supply real CoreRestart (L02 §4.4, §5.11 edited)
- L02 AC 2 read workers not built (needs worker threads + heavy routing in api)
- contract: StorageStatsSchema.freeDiskBytes nullable; BlobIdSchema /^blb_[0-9a-f]{64}$/; DiskGuard 'full' state
- own zip codec (no yazl/yauzl): stored entries, no ZIP64, fails >4GiB
- PathGrants.redeem not composed (P2) -> path procedures fail path.grant_invalid until wired; SecretsForStorage (P2)
- strings (R2): storage.confirm.{restore,delete_backup,export,import,wipe}.{title,detail}, storage.import.will_migrate, storage.integrity_failed detail
- touched interceptor.ts (critical disk gate), compose (applyPendingReplacement before openDb)

## P2

- contract: error codes secret.wrong_agent (+ secret.request_tainted M3); optional passphrase on vault.reset
- P1: host/runtime.ts pass secrets redactor to createLogger redact hook; compose returns ports with redacted logger (interceptor logs)
- P1: node-entry wire `koda-core vault init|change-passphrase` -> parseVaultArgs/runVaultCommand, no-echo prompt
- canary test bypasses interceptor (lint); P3 re-exported createInProcessClient from api/testing.ts -> rerun canary through interceptor
- AC 5: interrupted rekey not resumed at boot
- wire: PathGrants (secrets.paths) -> storage; FolderTrust -> agents; SecretsForStorage
- strings (R2): vault.reset.confirm_{title,detail}, secrets.reveal.confirm_{title,detail}, secrets.copy.confirm_{title,detail}

## P1

- vitest.config.ts: add 'src/main/**/*.test.ts' to node project (25 tests)
- package.json: dev:core script (L30 §5.13)
- host-bridge: Core->main restart message for leaveSafeMode (today exit code 75); network.changed source in main
- rpc/system.ts: v1.metrics.diskFreeBytes nullable
- build: stamp KODA_BUILD_ID
- db/lock.ts: LockInfo listen?/devAttach
- db writer before-commit hook so idempotency row is in the command's tx (M1 interim documented)
- AC 34 output part: undeclared output fields are dropped, not core.internal -> decide (keep: drop; reword AC)
- AC 1 second-instance two-process test missing
- compose.ts 422 lines, interceptor.ts 325 -> split
- strings: shell.quit._, shell.updating, shell.coreFailed._, shell.blocked.* (in src/main/strings.ts; also renderer locales)
- open: legacy.readUiSettings null (leveldb reader); Stop koda-core Windows path; tray (L25); os.setLoginItem unsupported on Linux until L29
