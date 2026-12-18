# M6 implementation reports

These reports group the work by integration. [Integration checks](integration-history.md) give the exact tested tree and local result for each merge. A passing check covers the unit and component projects. Real contracts, browser runs, desktop scenarios and platform-specific evidence have separate exit criteria.

## Scope and exit criteria

The work breakdown assigns the outstanding Code and CLI criteria, the inherited retests and the hardware checks. Only executable coverage and recorded exceptions count at the exit gate.

Topic `4dd2dda8934d` was integrated at `c89d153edb63`. The [decision log](../../spec/logic/RECONCILIATION.md) records R2303, R2305, R2307, R2309, R2311, R2313, R2315, R2317, R2319, R2321, R2323, R2325, R2327, R2329, R2331, R2333, R2335, R2337, R2339.

- [`docs/plan/m6-work-breakdown.md`](../../../docs/plan/m6-work-breakdown.md)

## Git policy

Repository configuration, executable selection and remote identity are checked at the operation boundary. Local fixtures include a destination change during LFS transfer. The transport tests use disposable endpoints.

Topic `4e806cebc717` was integrated at `70d362ad29c9`. The [decision log](../../spec/logic/RECONCILIATION.md) records R2400–R2405.

- [`docs/adr/0137-project-git.md`](../../../docs/adr/0137-project-git.md)
- [`src/core/code/git/markers.test.ts`](../../../src/core/code/git/markers.test.ts)
- [`src/core/code/git/project.test.ts`](../../../src/core/code/git/project.test.ts)
- [`src/core/code/git/registry.test.ts`](../../../src/core/code/git/registry.test.ts)
- [`src/core/code/git/transfer.test.ts`](../../../src/core/code/git/transfer.test.ts)

## Projects and recovery

The project registry ties path grants, checkout identity and trust to Git operations. Rewind uses private indexes. The suite exercises stale reviews, concurrent edits, deleted checkouts and both Git object formats.

Topic `003b57e15426` was integrated at `30545d3bbec0`. The [decision log](../../spec/logic/RECONCILIATION.md) records R2440–R2449.

- [`docs/adr/0138-project-writers.md`](../../../docs/adr/0138-project-writers.md)
- [`src/core/code/projects/checkpoints.test.ts`](../../../src/core/code/projects/checkpoints.test.ts)
- [`src/core/code/projects/maintenance.test.ts`](../../../src/core/code/projects/maintenance.test.ts)
- [`src/core/code/projects/panel.test.ts`](../../../src/core/code/projects/panel.test.ts)
- [`src/core/code/projects/parse-status.test.ts`](../../../src/core/code/projects/parse-status.test.ts)
- [`src/core/code/projects/profiles.test.ts`](../../../src/core/code/projects/profiles.test.ts)
- [`src/core/code/projects/registry.test.ts`](../../../src/core/code/projects/registry.test.ts)
- [`src/core/code/projects/workload.test.ts`](../../../src/core/code/projects/workload.test.ts)
- [`src/core/code/projects/worktrees.test.ts`](../../../src/core/code/projects/worktrees.test.ts)

## Terminals and ports

Desktop and headless clients share the PTY service. Host startup, process lifetime, backpressure, replay and port sampling have separate checks. Platform-specific terminal behavior needs the corresponding operating system.

Topic `4e0a39b21372` was integrated at `9d6246850d77`. The [decision log](../../spec/logic/RECONCILIATION.md) records R2480–R2487.

- [`docs/adr/0139-terminal-channels.md`](../../../docs/adr/0139-terminal-channels.md)
- [`src/core/api/compose/terminal-host.test.ts`](../../../src/core/api/compose/terminal-host.test.ts)
- [`src/core/host/pty.test.ts`](../../../src/core/host/pty.test.ts)
- [`src/core/terminals/port-monitor.test.ts`](../../../src/core/terminals/port-monitor.test.ts)
- [`src/core/terminals/recovery.test.ts`](../../../src/core/terminals/recovery.test.ts)
- [`src/core/terminals/sessions.test.ts`](../../../src/core/terminals/sessions.test.ts)
- [`src/core/workspace/local-workspace.test.ts`](../../../src/core/workspace/local-workspace.test.ts)
- [`src/core/workspace/local/terminal-listeners.test.ts`](../../../src/core/workspace/local/terminal-listeners.test.ts)
- [`src/main/pty-supervisor.test.ts`](../../../src/main/pty-supervisor.test.ts)

## Provider protocols

Session-scoped adapters translate vendor streams and approval callbacks. Single-use calls dispose their handles. Synthetic peers exercise protocol behavior without vendor accounts.

Topic `82167022a61d` was integrated at `f8151b42094f`. The [decision log](../../spec/logic/RECONCILIATION.md) records R2600–R2603.

- [`docs/adr/0143-runtime-processes.md`](../../../docs/adr/0143-runtime-processes.md)
- [`src/core/runtimes/adapters/authority.test.ts`](../../../src/core/runtimes/adapters/authority.test.ts)
- [`src/core/runtimes/adapters/boundaries.test.ts`](../../../src/core/runtimes/adapters/boundaries.test.ts)
- [`src/core/runtimes/adapters/events.test.ts`](../../../src/core/runtimes/adapters/events.test.ts)
- [`src/core/runtimes/adapters/lifecycle.test.ts`](../../../src/core/runtimes/adapters/lifecycle.test.ts)
- [`src/core/runtimes/adapters/oneshot.test.ts`](../../../src/core/runtimes/adapters/oneshot.test.ts)
- [`src/core/runtimes/adapters/streams.test.ts`](../../../src/core/runtimes/adapters/streams.test.ts)
- [`src/core/runtimes/adapters/supervised.test.ts`](../../../src/core/runtimes/adapters/supervised.test.ts)
- [`src/core/runtimes/adapters/vendors.test.ts`](../../../src/core/runtimes/adapters/vendors.test.ts)

## Runtime authority

The effective permission level follows the reviewed runtime, target and enforcement rows. Tests exercise changed coverage, cancellation and disposal of scoped callbacks.

Topic `faf13c7ea192` was integrated at `d13634a59fea`. The [decision log](../../spec/logic/RECONCILIATION.md) records R2640–R2644.

- [`docs/adr/0144-runtime-authority.md`](../../../docs/adr/0144-runtime-authority.md)
- [`src/core/guardrails/module.test.ts`](../../../src/core/guardrails/module.test.ts)
- [`src/core/provider-net/runtime-bridge/client.test.ts`](../../../src/core/provider-net/runtime-bridge/client.test.ts)
- [`src/core/provider-net/runtime-bridge/listener.test.ts`](../../../src/core/provider-net/runtime-bridge/listener.test.ts)
- [`src/core/runtimes/policy/bridge.test.ts`](../../../src/core/runtimes/policy/bridge.test.ts)
- [`src/core/runtimes/policy/mediation.test.ts`](../../../src/core/runtimes/policy/mediation.test.ts)
- [`src/core/runtimes/policy/policy.test.ts`](../../../src/core/runtimes/policy/policy.test.ts)
- [`src/core/runtimes/policy/write.test.ts`](../../../src/core/runtimes/policy/write.test.ts)

## Installation and subscriptions

Local discovery and explicit registration feed the provider directory. Configuration, disclosure, sign-in and a successful probe remain distinct. The process fixtures exercise installed, unsupported and signed-out outcomes.

Topic `662a6561d1f3` was integrated at `edf9a4cdc145`. The [decision log](../../spec/logic/RECONCILIATION.md) records R2392, R2560–R2566.

- [`docs/adr/0142-runtime-installation-authority.md`](../../../docs/adr/0142-runtime-installation-authority.md)
- [`src/core/api/compose/m5-platform.test.ts`](../../../src/core/api/compose/m5-platform.test.ts)
- [`src/core/api/compose/processes.test.ts`](../../../src/core/api/compose/processes.test.ts)
- [`src/core/host/pty.test.ts`](../../../src/core/host/pty.test.ts)
- [`src/core/providers/cli.test.ts`](../../../src/core/providers/cli.test.ts)
- [`src/core/providers/usage.test.ts`](../../../src/core/providers/usage.test.ts)
- [`src/core/runtimes/install/authority.test.ts`](../../../src/core/runtimes/install/authority.test.ts)
- [`src/core/runtimes/install/install.test.ts`](../../../src/core/runtimes/install/install.test.ts)
- [`src/core/runtimes/install/probe.test.ts`](../../../src/core/runtimes/install/probe.test.ts)
- [`src/core/secrets/child-env.test.ts`](../../../src/core/secrets/child-env.test.ts)

## Agent Git actions

The registry uses the active worktree and a repository-specific destination. The approval covers the exact operation and its recovery receipt. Tests include changed destinations, command arguments and retries.

Topic `9333082d493f` was integrated at `0b42aa5ccf28`. The [decision log](../../spec/logic/RECONCILIATION.md) records R2830–R2840.

- [`docs/adr/0149-agent-git.md`](../../../docs/adr/0149-agent-git.md)
- [`src/core/code/git/markers.test.ts`](../../../src/core/code/git/markers.test.ts)
- [`src/core/code/git/registry.test.ts`](../../../src/core/code/git/registry.test.ts)
- [`src/core/code/git/transfer.test.ts`](../../../src/core/code/git/transfer.test.ts)
- [`src/core/code/projects/agent-tools.test.ts`](../../../src/core/code/projects/agent-tools.test.ts)
- [`src/core/guardrails/service/call-facts.test.ts`](../../../src/core/guardrails/service/call-facts.test.ts)
- [`src/core/tools/git/catalogue.test.ts`](../../../src/core/tools/git/catalogue.test.ts)
- [`src/core/tools/pipeline/operations.test.ts`](../../../src/core/tools/pipeline/operations.test.ts)

## Forge operations

Review actions use the selected repository, account and current pull head. Fixtures exercise comments, merge preconditions, pipeline streams and ambiguous write results. Hosted repository permissions were not exercised.

Topic `f26bc9daa49c` was integrated at `a36fc99eccd5`. The [decision log](../../spec/logic/RECONCILIATION.md) records R2680–R2688.

- [`docs/adr/0146-forge-transport.md`](../../../docs/adr/0146-forge-transport.md)
- [`src/core/forge/approvals.test.ts`](../../../src/core/forge/approvals.test.ts)
- [`src/core/forge/forge.test.ts`](../../../src/core/forge/forge.test.ts)
- [`src/core/forge/pipelines.test.ts`](../../../src/core/forge/pipelines.test.ts)
- [`src/core/forge/transport.test.ts`](../../../src/core/forge/transport.test.ts)
- [`src/core/forge/vendors.test.ts`](../../../src/core/forge/vendors.test.ts)

## PostgreSQL

Account, destination and operation checks apply to parsed queries before dispatch. Limits include transaction duration and result size. The separate local database run covers server behavior beyond the simulated driver.

Topic `7475860614b3` was integrated at `d8bd326875c1`. The [decision log](../../spec/logic/RECONCILIATION.md) records R2730–R2734.

- [`docs/adr/0147-postgres.md`](../../../docs/adr/0147-postgres.md)
- [`src/core/integrations/accounts/postgres.test.ts`](../../../src/core/integrations/accounts/postgres.test.ts)
- [`src/core/integrations/hosts/hosts.test.ts`](../../../src/core/integrations/hosts/hosts.test.ts)
- [`src/core/integrations/postgres/endpoint.test.ts`](../../../src/core/integrations/postgres/endpoint.test.ts)
- [`src/core/integrations/postgres/isolated.test.ts`](../../../src/core/integrations/postgres/isolated.test.ts)
- [`src/core/integrations/postgres/results.test.ts`](../../../src/core/integrations/postgres/results.test.ts)
- [`src/core/integrations/postgres/sql.test.ts`](../../../src/core/integrations/postgres/sql.test.ts)
- [`src/core/provider-net/postgres/peer.test.ts`](../../../src/core/provider-net/postgres/peer.test.ts)

## Native integrations

The connector registry checks account authority, operation scope, destination and download origin. Test services stand in for authenticated vendor APIs.

Topic `73adb73742ef` was integrated at `2fe1508d4e05`. The [decision log](../../spec/logic/RECONCILIATION.md) records R2780–R2784, R3240.

- [`docs/adr/0148-native-account-dispatch.md`](../../../docs/adr/0148-native-account-dispatch.md)
- [`src/core/api/compose/m6-project-helper.test.ts`](../../../src/core/api/compose/m6-project-helper.test.ts)
- [`src/core/integrations/accounts/native-connect.test.ts`](../../../src/core/integrations/accounts/native-connect.test.ts)
- [`src/core/integrations/native/board.test.ts`](../../../src/core/integrations/native/board.test.ts)
- [`src/core/integrations/native/credentials.test.ts`](../../../src/core/integrations/native/credentials.test.ts)
- [`src/core/integrations/native/forge-matrix.test.ts`](../../../src/core/integrations/native/forge-matrix.test.ts)
- [`src/core/integrations/native/google.test.ts`](../../../src/core/integrations/native/google.test.ts)
- [`src/core/integrations/native/graph.test.ts`](../../../src/core/integrations/native/graph.test.ts)
- [`src/core/integrations/native/m6.test.ts`](../../../src/core/integrations/native/m6.test.ts)
- [`src/core/integrations/native/mixed.test.ts`](../../../src/core/integrations/native/mixed.test.ts)
- [`src/core/integrations/native/producer.test.ts`](../../../src/core/integrations/native/producer.test.ts)
- [`src/core/integrations/native/reads.test.ts`](../../../src/core/integrations/native/reads.test.ts)
- [`src/core/integrations/native/reviews.test.ts`](../../../src/core/integrations/native/reviews.test.ts)
- [`src/core/integrations/native/shopify.test.ts`](../../../src/core/integrations/native/shopify.test.ts)
- [`src/core/integrations/policy/routing.test.ts`](../../../src/core/integrations/policy/routing.test.ts)

## CLI and tool composition

The production composition binds the helper to the active process. Tests cover MCP, pending approvals, interactive forms, disconnects and cross-session replies.

Topic `ae9c3265036e` was integrated at `a7302c2ac515`. The [decision log](../../spec/logic/RECONCILIATION.md) records R3130–R3140, R3265.

- [`docs/adr/0156-runtime-bridge.md`](../../../docs/adr/0156-runtime-bridge.md)
- [`src/core/api/compose/live.test.ts`](../../../src/core/api/compose/live.test.ts)
- [`src/core/api/compose/m6-bridge-client.test.ts`](../../../src/core/api/compose/m6-bridge-client.test.ts)
- [`src/core/api/compose/m6-bridge-mcp.test.ts`](../../../src/core/api/compose/m6-bridge-mcp.test.ts)
- [`src/core/api/compose/m6-bridge.test.ts`](../../../src/core/api/compose/m6-bridge.test.ts)
- [`src/core/api/compose/runner-tools.test.ts`](../../../src/core/api/compose/runner-tools.test.ts)
- [`src/core/guardrails/approvals/approvals.test.ts`](../../../src/core/guardrails/approvals/approvals.test.ts)
- [`src/core/runtimes/adapters/lifecycle.test.ts`](../../../src/core/runtimes/adapters/lifecycle.test.ts)
- [`src/core/runtimes/policy/bridge.test.ts`](../../../src/core/runtimes/policy/bridge.test.ts)
- [`src/core/runtimes/policy/mediation.test.ts`](../../../src/core/runtimes/policy/mediation.test.ts)
- [`src/core/runtimes/policy/scratch.test.ts`](../../../src/core/runtimes/policy/scratch.test.ts)
- [`src/core/tools/pipeline/dynamic.test.ts`](../../../src/core/tools/pipeline/dynamic.test.ts)
- [`src/core/tools/pipeline/runtime.test.ts`](../../../src/core/tools/pipeline/runtime.test.ts)
- [`test/contract/m3-coverage.contract.ts`](../../../test/contract/m3-coverage.contract.ts)
- [`test/contract/m3-status.contract.ts`](../../../test/contract/m3-status.contract.ts)
- [`test/contract/m3-tools.contract.ts`](../../../test/contract/m3-tools.contract.ts)

## CLI turns and context

The session scheduler owns start, interruption, handoff and recovery. Usage is attributed to the active turn. Runtime compaction can complete with no measurable savings.

Topic `338ee0519cba` was integrated at `4483123a84d9`. The [decision log](../../spec/logic/RECONCILIATION.md) records R3080–R3084.

- [`docs/adr/0154-runtime-turn-ownership.md`](../../../docs/adr/0154-runtime-turn-ownership.md)
- [`src/core/context/compaction/service.test.ts`](../../../src/core/context/compaction/service.test.ts)
- [`src/core/context/slash-commands.test.ts`](../../../src/core/context/slash-commands.test.ts)
- [`src/core/engine/cli/control.test.ts`](../../../src/core/engine/cli/control.test.ts)
- [`src/core/engine/cli/handoff.test.ts`](../../../src/core/engine/cli/handoff.test.ts)
- [`src/core/engine/cli/lifecycle.test.ts`](../../../src/core/engine/cli/lifecycle.test.ts)
- [`src/core/engine/cli/recovery.test.ts`](../../../src/core/engine/cli/recovery.test.ts)
- [`src/core/engine/cli/stream.test.ts`](../../../src/core/engine/cli/stream.test.ts)
- [`src/core/engine/cli/usage.test.ts`](../../../src/core/engine/cli/usage.test.ts)
- [`src/core/engine/runner/call-approvals.test.ts`](../../../src/core/engine/runner/call-approvals.test.ts)

## Runtime files

The workspace lease tracks selected roots, agent skills and copied attachments. The journal records changed instructions for review and excludes unreviewed files from readers. Tests cover edits while the process is closing.

Topic `3c207e21483d` was integrated at `288e4c48746c`. The [decision log](../../spec/logic/RECONCILIATION.md) records R3180–R3186.

- [`docs/adr/0157-runtime-file-leases.md`](../../../docs/adr/0157-runtime-file-leases.md)
- [`src/core/api/compose/m6-runtime-files-attachments.test.ts`](../../../src/core/api/compose/m6-runtime-files-attachments.test.ts)
- [`src/core/api/compose/m6-runtime-files-ownership.test.ts`](../../../src/core/api/compose/m6-runtime-files-ownership.test.ts)
- [`src/core/api/compose/m6-runtime-files-scan.test.ts`](../../../src/core/api/compose/m6-runtime-files-scan.test.ts)
- [`src/core/api/compose/m6-runtime-files-sync.test.ts`](../../../src/core/api/compose/m6-runtime-files-sync.test.ts)
- [`src/core/api/compose/m6-runtime-files.test.ts`](../../../src/core/api/compose/m6-runtime-files.test.ts)
- [`src/core/artifacts/lifecycle.test.ts`](../../../src/core/artifacts/lifecycle.test.ts)
- [`src/core/sandbox/command-files.test.ts`](../../../src/core/sandbox/command-files.test.ts)
- [`src/core/skills/cli-ownership.test.ts`](../../../src/core/skills/cli-ownership.test.ts)

## Helper delivery

A trusted application entry point starts the local helper. Packaging checks exercise path resolution and the delivered entry point. Signing of release artifacts belongs to M11.

Topic `c89147cba656` was integrated at `aac2109926e8`. The [decision log](../../spec/logic/RECONCILIATION.md) records R3430–R3431.

- [`docs/adr/0167-local-runtime-helper.md`](../../../docs/adr/0167-local-runtime-helper.md)
- [`src/core/host/runtime-helper.test.ts`](../../../src/core/host/runtime-helper.test.ts)
- [`src/core/runtimes/policy/helper.test.ts`](../../../src/core/runtimes/policy/helper.test.ts)
- [`test/contract/runtime-helper.contract.ts`](../../../test/contract/runtime-helper.contract.ts)
- [`test/vite/runtime-helper.test.ts`](../../../test/vite/runtime-helper.test.ts)

## One-shot roles

The role adapter rechecks the model, credential, budget and kill switch before launch. Tests check usage by purpose and retry only the memory groups that remain eligible.

Topic `f7cd448e058b` was integrated at `5a5180c5c371`. The [decision log](../../spec/logic/RECONCILIATION.md) records R3380–R3383.

- [`docs/adr/0165-one-shot-role-authority.md`](../../../docs/adr/0165-one-shot-role-authority.md)
- [`src/core/api/compose/adapters.test.ts`](../../../src/core/api/compose/adapters.test.ts)
- [`src/core/api/compose/m6-role-call-authority.test.ts`](../../../src/core/api/compose/m6-role-call-authority.test.ts)
- [`src/core/api/compose/m6-role-call.test.ts`](../../../src/core/api/compose/m6-role-call.test.ts)
- [`src/core/api/compose/runner-title.test.ts`](../../../src/core/api/compose/runner-title.test.ts)
- [`src/core/memory/consolidate-role.test.ts`](../../../src/core/memory/consolidate-role.test.ts)
- [`src/core/memory/consolidate.test.ts`](../../../src/core/memory/consolidate.test.ts)
- [`src/core/model-policy/resolve.test.ts`](../../../src/core/model-policy/resolve.test.ts)

## Subscription refusals

A limit can lead to a consented fallback before the turn has side effects. The engine preserves the original result once tools have run. The tests exercise both paths.

Topic `d7c0afae23c1` was integrated at `f2b12518ab9e`. The [decision log](../../spec/logic/RECONCILIATION.md) records R3500–R3501.

- [`docs/adr/0170-cli-quota-handoff.md`](../../../docs/adr/0170-cli-quota-handoff.md)
- [`src/core/engine/cli/crossing-effects.test.ts`](../../../src/core/engine/cli/crossing-effects.test.ts)
- [`src/core/engine/cli/crossing.test.ts`](../../../src/core/engine/cli/crossing.test.ts)
- [`src/core/runtimes/adapters/events-quota.test.ts`](../../../src/core/runtimes/adapters/events-quota.test.ts)

## Browser and headless contracts

Code and runtime paths use the same validating client on both legs. A checked refusal and a validated value are recorded separately. Fixture repositories and terminals are confined to the browser simulator or a test process.

Topic `ab1e78bbbdb2` was integrated at `42f8d51d09f5`. The [decision log](../../spec/logic/RECONCILIATION.md) records R2930–R2934, R3287.

- [`docs/adr/0151-browser-code-state.md`](../../../docs/adr/0151-browser-code-state.md)
- [`src/renderer/src/features/chat/components/ChatLive.test.tsx`](../../../src/renderer/src/features/chat/components/ChatLive.test.tsx)
- [`src/renderer/src/services/mock-core/code/projects.test.ts`](../../../src/renderer/src/services/mock-core/code/projects.test.ts)
- [`src/renderer/src/services/mock-core/code/terminals.test.ts`](../../../src/renderer/src/services/mock-core/code/terminals.test.ts)
- [`src/renderer/src/services/mock-core/context/slash.test.ts`](../../../src/renderer/src/services/mock-core/context/slash.test.ts)
- [`src/renderer/src/services/mock-core/forge/forge.test.ts`](../../../src/renderer/src/services/mock-core/forge/forge.test.ts)
- [`src/renderer/src/services/mock-core/handlers/providers.test.ts`](../../../src/renderer/src/services/mock-core/handlers/providers.test.ts)
- [`src/renderer/src/services/mock-core/runtimes/observations.test.ts`](../../../src/renderer/src/services/mock-core/runtimes/observations.test.ts)
- [`src/renderer/src/services/mock-core/simulator/usage.test.ts`](../../../src/renderer/src/services/mock-core/simulator/usage.test.ts)
- [`test/contract/connections-postgres.contract.ts`](../../../test/contract/connections-postgres.contract.ts)
- [`test/contract/m1-shapes.contract.ts`](../../../test/contract/m1-shapes.contract.ts)
- [`test/contract/m3-coverage.contract.ts`](../../../test/contract/m3-coverage.contract.ts)
- [`test/contract/m3-renderer-meta.contract.ts`](../../../test/contract/m3-renderer-meta.contract.ts)
- [`test/contract/m3-status.contract.ts`](../../../test/contract/m3-status.contract.ts)
- [`test/contract/m6-demo.contract.ts`](../../../test/contract/m6-demo.contract.ts)
- [`test/contract/m6-fixture.contract.ts`](../../../test/contract/m6-fixture.contract.ts)
- [`test/contract/m6-runtimes.contract.ts`](../../../test/contract/m6-runtimes.contract.ts)
- [`test/contract/matrix.contract.ts`](../../../test/contract/matrix.contract.ts)
- [`test/contract/providers-canary.contract.ts`](../../../test/contract/providers-canary.contract.ts)

## Code screens and profiles

Project, note, review and terminal actions use the typed client. The UI preserves drafts across failed calls, checks both sides of a pull request and refreshes account and repository state.

Topic `2bc596950a05` was integrated at `e5b322551f3e`. The [decision log](../../spec/logic/RECONCILIATION.md) records R2880–R2897, R3293, R3297.

- [`docs/adr/0150-code-renderer.md`](../../../docs/adr/0150-code-renderer.md)
- [`src/renderer/src/app/legacy-screens.desktop.test.tsx`](../../../src/renderer/src/app/legacy-screens.desktop.test.tsx)
- [`src/renderer/src/features/code/changes/worktree-actions.test.tsx`](../../../src/renderer/src/features/code/changes/worktree-actions.test.tsx)
- [`src/renderer/src/features/code/hooks/use-git-profile-picker.test.tsx`](../../../src/renderer/src/features/code/hooks/use-git-profile-picker.test.tsx)
- [`src/renderer/src/features/code/issues/IssueDrawer.test.tsx`](../../../src/renderer/src/features/code/issues/IssueDrawer.test.tsx)
- [`src/renderer/src/features/code/lib/commit-flow.test.ts`](../../../src/renderer/src/features/code/lib/commit-flow.test.ts)
- [`src/renderer/src/features/code/lib/opened-pull.test.ts`](../../../src/renderer/src/features/code/lib/opened-pull.test.ts)
- [`src/renderer/src/features/code/lib/page-count.test.ts`](../../../src/renderer/src/features/code/lib/page-count.test.ts)
- [`src/renderer/src/features/code/lib/pipeline.test.ts`](../../../src/renderer/src/features/code/lib/pipeline.test.ts)
- [`src/renderer/src/features/code/pipelines/stream.test.ts`](../../../src/renderer/src/features/code/pipelines/stream.test.ts)
- [`src/renderer/src/features/code/projects/AddProjectDialog.test.tsx`](../../../src/renderer/src/features/code/projects/AddProjectDialog.test.tsx)
- [`src/renderer/src/features/code/projects/project-review.test.tsx`](../../../src/renderer/src/features/code/projects/project-review.test.tsx)
- [`src/renderer/src/features/code/pulls/MergeBox.test.tsx`](../../../src/renderer/src/features/code/pulls/MergeBox.test.tsx)
- [`src/renderer/src/features/code/terminal/TerminalSessions.test.tsx`](../../../src/renderer/src/features/code/terminal/TerminalSessions.test.tsx)
- [`src/renderer/src/features/code/terminal/terminal-io.test.ts`](../../../src/renderer/src/features/code/terminal/terminal-io.test.ts)
- [`src/renderer/src/features/home/lib/summary.test.ts`](../../../src/renderer/src/features/home/lib/summary.test.ts)
- [`src/renderer/src/features/settings/lib/git-settings.test.ts`](../../../src/renderer/src/features/settings/lib/git-settings.test.ts)
- [`src/renderer/src/services/code.test.ts`](../../../src/renderer/src/services/code.test.ts)
- [`src/renderer/src/services/data/code-cache.test.ts`](../../../src/renderer/src/services/data/code-cache.test.ts)
- [`src/renderer/src/services/data/streams.test.ts`](../../../src/renderer/src/services/data/streams.test.ts)
- [`src/renderer/src/shared/git-profiles/git-profiles.test.ts`](../../../src/renderer/src/shared/git-profiles/git-profiles.test.ts)
- [`test/contract/behaviour.contract.ts`](../../../test/contract/behaviour.contract.ts)

## CLI file preservation on Windows

The instruction inventory follows the native path separator. A checkout can carry an edit across a rename even while timestamps remain unchanged. Recovery retains an authenticated receipt and never replaces a competing directory. The desktop fixture tests replacement under a watcher, without a watcher and with a simulated change of identity. Only native CI can confirm the Windows result.

Topic `78a33864b79e` was integrated at `ef809419bf92`. The [decision log](../../spec/logic/RECONCILIATION.md) records R3830–R3832.

- [`src/core/api/compose/m6-runtime-files-scan.test.ts`](../../../src/core/api/compose/m6-runtime-files-scan.test.ts)
- [`src/core/api/compose/m6-runtime-files.test.ts`](../../../src/core/api/compose/m6-runtime-files.test.ts)
- [`src/core/sandbox/instruction-guard.test.ts`](../../../src/core/sandbox/instruction-guard.test.ts)
- [`src/core/skills/cli-ownership.test.ts`](../../../src/core/skills/cli-ownership.test.ts)
- [`src/core/skills/cli-retirement.test.ts`](../../../src/core/skills/cli-retirement.test.ts)
