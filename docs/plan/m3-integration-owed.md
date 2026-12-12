# M3 owed (from package reports)

## X (merged)

- contracts: TurnContextRefSchema.blobId (entities/context.ts) and turn.context.blobId (session-events.ts) use idSchema('blb') -> must be BlobIdSchema (blb_<64hex>); X bypasses in assembly/refs.ts
- compose/usage.ts: buildUsage needs late-bound estimator (context.estimator)
- assembler not wired: N builds context.assembler(ports) at step 9; ports RunsRead(N/S), AgentPrompts(agents), EnvironmentRead(G/T), ContextTools/VisibleClasses(T), ModelProfiles(catalogue), MessagesRead(S), TurnContextStore(storage), TextRedactor(secrets), Envelope(T)
- S must call accounting.assertMessageFits from sessions.send (L07 AC 26)
- AC 3/25 end-to-end on fake provider body: needs N
- R-a: mock chat.slashCommands; strings chat.slash.{clear,model,fork,plan,export,help} en/pt-BR (texts in X report)
- L07 spec notes: §5.1.1 blob JSON sections 1-11,13; §5.10 M3 command list; §6 window_exceeded when estimate > limitTokens; §11 <handoff_summary>

## G (merged)

- approval halves AC 6/18/20/22/27 -> A + P; AC 37 load/unlock + AC 53 -> M (G exports GUARDRAIL_RULES_COVERED, EGRESS_HOSTS_COVERED); AC 11 sandbox-unreadable -> P (builtInDenylist)
- wiring: ToolClassesSource from T (explain answers tool.not_found until); PolicyEnvironment kill switch (A) + sandbox (P); agentMacValid false until M (modes capped at ask); prepareCovered/rowMac throw core.internal until M -> createRule etc fail on real Core
- strings guardrails.rule.preview.{command,path,host,recipient,tool}, guardrails.detail.{tool,target,command,url,recipient} (texts in G report)
- L09 §5.7.2 and §5.18 edited by G
- flaky? src/features/agents/create/CreatePreview.test.tsx findByText timeout under load

## P (branch worktree-agent-aec4b4584d785d57d)

- eslint.config.js: add src/core/egress-proxy/**/*.ts to NETWORK_FILES, drop per-line suppressions
- Sandbox.wrap sync vs async library: wrap returns null; T must spawn via ProcessSpawner {sandboxed:true, profile}; make port async or drop wrap
- SpawnedProcess gained stdin/stdout/stderr/stop -> fakes in other packages may break
- wiring after G: sandboxFacade({feed, targets: procs.targets, state: G reader}) -> serve guardrails.setAllowUnsandboxed; G state sandbox rows from targets.rows(); EgressPolicy from G (now refuse-all), EgressApprovals from A (noop), G builtInDenylist into profile, CoveredWriter from M
- V: call registry.reapOrphans(bootId) at boot step 1
- AC 45 npm install under sandbox -> wave 2 (P2); macOS Seatbelt, ps lstart -> macos CI; AppArmor userns host manual
- Windows: no Job Object without addon; orphan tree not reaped after Core crash (residual, needs decision/addon)
- L09 §5.10/§5.11 edited by P (ack now always required to turn allowUnsandboxed on; proxy token visible in argv to same-user processes: residual)
- strings guardrails.sandbox.reason.{bwrap_missing,socat_missing,userns_restricted,seatbelt_failed} (texts in P report)
- settings/host-sources.ts still uses child_process directly
- load-flaky: test/lint/eslint-rules.test.ts 5s timeout; CreatePreview.test.tsx

## A wave 1 (branch worktree-agent-ae9f217f09121f591)

- guardrails/index.ts must add: export * from './approvals' './budgets' './kill-switch' './limits'
- compose: new compose/guardrails-safety.ts factory, safety: f?.safety ?? safety.facade; interim adapters (S noop, rules prepare null, covered via M, spend undefined, sandbox [] -> later P targets.rows()); A's 12 procedures then served
- compose access loaders for approvals.answer / approvals.retry -> approvals.accessRow(id) (devices cannot answer until)
- core/host/bridge-channel.ts: route shortcut.fired / tray.action to KillSwitchHost.handle; register kill-switch shortcut at boot
- guardrails.state served by A's facade (killSwitch.state()) — G did not claim it (G served 12 others) OK; sandbox rows from P
- M must call killSwitch.onVaultUnlocked(); S provides RunTransitions/ApprovalRuns/ApprovalLog/KillSwitchRuns; T ApprovalCalls/InFlightWork; L Spend; external grants in memory (AC 47 restart half needs S)
- narrow choices to review (in report): egress Retry always queues; run_stopped keeps outcome_unknown pending; locked setBudget overlay only narrowing; copyAgentDay MAC unsigned w/o ticket

## U (branch worktree-agent-a7948ab5a0f41f9be)

- SECURITY: tools/secret/agent-forms.ts writes secure_forms/secrets tables directly; move into core/secrets (submitRequested binds agent-origin values in its txn, or SecretStore.claimAgentForm) per L03 §5.4 step 4
- toolInputs.answer returns tool.input_not_pending until S sets toolInputs.sessionLog (late port)
- U added export lines to T's core/tools/index.ts; routes/tools.ts handler (T touches same file); ToolSpec/ToolRegistry.register missing in core/tools/ports.ts -> fold tools/ui/spec.ts (providerExecuted)
- no net.unreachable code (uses provider.unreachable) -> add code?
- contract gaps: MediaItem/CardItem/LinkPreview.image can't carry remote URL for click-to-load placeholder (non-allowlisted remote image dropped => FEATURE GAP vs L03 "click to load"); form block lacks target origin / requesting agent fields
- usage purpose `tool` for search fee: no fee source
- spec conflict: L03 AC 24 rpc.invalid_input vs tool.invalid_input; L08 AC 25 origin_mismatch vs secret.wrong_agent -> fix specs
- SessionPorts.forSession adapter needed (Workspace.listListeningPorts has no session arg)
- string secure_form.purpose.agent_request (en: An agent asked for a secret / pt: Um agente pediu um segredo) — key in a constant, i18n test doesn't see it
- web_fetch: turndown only, no PDF text (unpdf/defuddle at M4)

## R-a (branch worktree-agent-aa9e93b5d11e1667b, HEAD 1de9955) — e2e not rerun after last fix

- mock serves 38 0.4 paths; AgentsLiveFeed in App.tsx; legacyServices ready; R-b: delete app/activity/**, canned-replies, switch services to legacyServices, chat store on sessions.events, regenerate behaviour.list.json
- edited eslint.config.js (AC 30 block), test/lint/eslint-rules.test.ts, test/contract/m1-shapes.contract.ts, services/data/data-layer.ts

## T (branch worktree-agent-aab48a983df016382, HEAD d5fd782) — check/format not rerun; commits carry "Opus 5.5" trailer (left)

- StreamingSpawner from P at compose; covered-write narrow throws core.internal until M (VaultInfo.narrowCovered now exists in M); pipeline built by runner tools.pipeline({...})
- fixture tools registration in test builds (specFromFixture) -> V/coordinator; read_file binary -> tool.binary_file until L14; m3-verify 6 macOS not settled
- compose: createTools block + tools facade line; router tools?: ToolsFacade

## M (branch worktree-agent-a142d8f3051b907a4, HEAD e5cad13) — check not rerun

- agents + settings guardrails.* NOT registered as covered in prod (AWAITING_OWNER_SIGNING): need compose/agents.ts vault port so insert/update/duplicate/onboarding sign; settings.set of guardrails.* sign; then remove from list
- compose/storage.ts: add secrets.rowMac.sanitizer to import/restore sanitizers
- migrations: model_defaults.fallback_allow_crossing, provider_credentials.rotate_on_limit lack mac column (R102 consents covered rows at M3) -> new migration
- contract: vault.anchorRead/Write lack instanceId; row_mac.invalid.cause enum lacks inserted/deleted/replayed
- L03 AC 39 same-machine restore branch not built; koda-keychain addon absent (anchor in kernel_meta)
- string storage.import.covered_reset (en: A permission from the archive was reset to its default. / pt: Uma permissão do arquivo foi redefinida para o padrão.)
- M edited storage/seal.ts, routes/guardrails.ts, system.test.ts, main/bridge-handlers.ts, main/strings-table.ts, secrets/*

## S (branch worktree-agent-a9af31501c492a4d7, HEAD 30b2892) — "Opus 5.5" trailer

- not done: L06 AC 31, 56 (accessLoaders for conversations.switchModel, sessions.rewind in compose); AC 55 restore/import half (data.replaced code + storage hook)
- compose closeModules: engineRuns.runs.scheduler.stop(); search module: message doc kind + register runs.messageSearch; API stream registry acks for sessions.events; error catalogue: data.replaced, limit.reached; streams/waker.ts duplicate of api/waker.ts -> kernel
- string run.notice.forked_from (en: Forked from {{title}} / pt: Ramificado de {{title}})
- S must call accounting.assertMessageFits (X) ; set toolInputs.sessionLog (U)

## PROCESS

- machine OOMs (exit 137) when many agents run checks at once: run verification serially; limit parallel agents to ~4; logs in per-agent files
