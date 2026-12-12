import type { GuardrailsState } from '@koda/contracts/entities/guardrails';
import type { WriteTx } from '../../db';
import type { EngineRuns } from '../../engine';
import {
  createApprovals,
  createBudgets,
  createKillSwitch,
  createKillSwitchHost,
  createLimits,
  type ApprovalCalls,
  type ApprovalLog,
  type ApprovalRules,
  type ApprovalRuns,
  type ApprovalsService,
  type BudgetsService,
  type CallCost,
  type CoveredTicket,
  type CoveredWrites,
  type GuardrailsPolicy,
  type InFlightWork,
  type IntegrityStates,
  type KillSwitchBridge,
  type KillSwitchHost,
  type KillSwitchService,
  type LimitsService,
  type RunFacts,
} from '../../guardrails';
import { isKodaError } from '../../kernel';
import type { SafetyFacade } from '../routes/approvals';
import type { CoveredSigning } from './covered';
import type { Late } from './late';
import type { Kernel } from './types';

/**
 * Step 6 of the M3 breakdown §2.5, package A's half (L09 §4.1, §5.8, §5.12, §5.13, §5.16):
 * approvals, budgets, loop limits and the kill switch over the real ports — M's covered writes
 * (`compose/covered.ts`), G's rules, S's run transitions and session log (late: S is composed
 * after guardrails), P's sandbox rows and M's integrity block. What wave 2 owns stays explicit:
 * the tool-call side of an approval (`calls`, `inFlight`) is the runner's (N) and L's `Spend` is
 * absent (spend reads as unknown, L00 rule 12).
 */
export interface SafetyArea {
  approvals: ApprovalsService;
  budgets: BudgetsService;
  limits: LimitsService;
  killSwitch: KillSwitchService;
  facade: SafetyFacade;
  /** Main → Core `shortcut.fired` / `tray.action`; `undefined` headless. */
  host: KillSwitchHost | undefined;
  stop(): void;
}

export interface SafetyDeps {
  signing: CoveredSigning;
  policy: GuardrailsPolicy;
  engineRuns: Late<EngineRuns>;
  sandboxRows: () => GuardrailsState['sandbox'];
  integrity: IntegrityStates;
  cost: CallCost;
  /** The runner's (N) side of a waiting call; `interimCalls` until N lands. */
  calls: ApprovalCalls;
  inFlight: InFlightWork;
  bridge: KillSwitchBridge | undefined;
}

/** M's protocol as A consumes it: values are signed through the `COVERED_ROWS` entry. */
export function safetyCovered(signing: CoveredSigning): CoveredWrites {
  return {
    async prepare(changes) {
      const raw = await signing.prepare(changes);
      const ticket: CoveredTicket = {
        sign(table, key, values, tx) {
          // `guardrail_state` is the protocol's own row: M writes it (with its MAC) from the
          // values announced at `prepare`; A stores the same values and that MAC.
          if (table === 'guardrail_state') {
            signing.apply(tx, raw);
            return tx.conn
              .prepare('select mac from guardrail_state where id = 1')
              .pluck()
              .get() as string;
          }
          return signing.macOf(table, key, values, tx, raw);
        },
        apply: (tx) => signing.apply(tx, raw),
      };
      return ticket;
    },
  };
}

/** S's run transitions as approvals move a run (L06 §4.1 rows 9–14, 23, 23a). */
export function approvalRunsOf(k: Pick<Kernel, 'db'>, runs: Late<EngineRuns>): ApprovalRuns {
  const select = k.db.conn.prepare(
    `select id, root_run_id, session_id, conversation_id, agent_id, unattended, runtime, status,
       hold_reason from runs where id = ?`,
  );
  const apply = (
    runId: string,
    event: Parameters<EngineRuns['transitions']['apply']>[1],
    tx: WriteTx,
    approvalKind?: string,
  ) => {
    runs
      .get()
      .transitions.apply(
        runId,
        event,
        'system',
        approvalKind === undefined ? {} : { approvalKind },
        tx,
      );
  };
  return {
    facts(runId): RunFacts | undefined {
      const row = select.get(runId) as
        | {
            id: string;
            root_run_id: string | null;
            session_id: string;
            conversation_id: string;
            agent_id: string;
            unattended: number | null;
            runtime: string | null;
            status: string;
            hold_reason: string | null;
          }
        | undefined;
      if (!row) return undefined;
      return {
        id: row.id,
        rootRunId: row.root_run_id ?? row.id,
        sessionId: row.session_id,
        conversationId: row.conversation_id,
        agentId: row.agent_id,
        unattended: row.unattended === 1,
        runtime: row.runtime === null || row.runtime === 'native' ? 'native' : 'external',
        status: row.status,
        holdReason: row.hold_reason,
      };
    },
    expired(runId, approval, tx) {
      apply(
        runId,
        approval.kind === 'outcome_unknown' ? 'unknown_expired' : 'approval_expired',
        tx,
        approval.kind,
      );
    },
    answered(runId, approval, effect, tx) {
      if (effect === 'stop') apply(runId, 'stop', tx);
      else if (approval.kind === 'outcome_unknown') apply(runId, 'unknown_resolved', tx);
      else apply(runId, 'answered', tx, approval.kind);
    },
    retried(runId, _outcome, tx) {
      apply(runId, 'retry', tx);
    },
    continuedWithout(runId, _approvalId, tx) {
      apply(runId, 'continue_without', tx);
    },
  };
}

/** S's session log lines of an approval (L06 §3.4). */
export function approvalLogOf(runs: Late<EngineRuns>): ApprovalLog {
  return {
    append(sessionId, event, tx) {
      runs.get().log.append(tx, sessionId, {
        type: event.type,
        runId: event.type === 'approval.requested' ? (event.runId ?? null) : null,
        stepId: null,
        payload: { approvalId: event.approvalId },
        principal: 'system',
      });
    },
  };
}

/** G's rule store behind "Always allow" (§5.8.2 item 5); `null` when it cannot be signed now. */
export function approvalRulesOf(policy: GuardrailsPolicy): ApprovalRules {
  return {
    async prepare(input) {
      try {
        const prepared = await policy.rules.prepareCreate(input.rule, input.principal, {
          source: 'approval',
          approvalId: input.approvalId,
          pending: input.status === 'pending_confirmation',
        });
        return { commit: (tx) => prepared.commit(tx) };
      } catch (error) {
        if (isKodaError(error) && error.code === 'vault.locked') return null;
        throw error;
      }
    },
  };
}

/**
 * Until the runner (N) owns the waiting call: the call row is read from `tool_calls`; settling and
 * re-deciding are the runner's, so Retry of a native call answers `approval.not_expired` (nothing
 * is executed, fail closed).
 */
export function interimCalls(k: Pick<Kernel, 'db' | 'logger'>): ApprovalCalls {
  const select = k.db.conn.prepare(
    'select status, args_digest, executor, classes from tool_calls where step_id = ?',
  );
  return {
    info(stepId) {
      const row = select.get(stepId) as
        { status: string; args_digest: string; executor: string; classes: string } | undefined;
      if (!row) return undefined;
      let classes: string[] = [];
      try {
        const parsed: unknown = JSON.parse(row.classes);
        if (Array.isArray(parsed)) classes = parsed.filter((c) => typeof c === 'string');
      } catch {
        classes = [];
      }
      return {
        status: row.status,
        argsDigest: row.args_digest,
        executor: row.executor === 'runtime' ? 'runtime' : 'koda',
        classes: classes as never,
      };
    },
    settle(stepId) {
      k.logger.debug('approval settled with no runner attached', { stepId });
    },
    resolveUnknown(stepId) {
      k.logger.debug('outcome resolved with no runner attached', { stepId });
    },
    decideAgain: () => undefined,
  };
}

export function buildSafety(k: Kernel, deps: SafetyDeps): SafetyArea {
  const covered = safetyCovered(deps.signing);
  const vault = { unlocked: () => deps.signing.unlocked() };
  const agentOf = k.db.conn.prepare('select agent_id from runs where id = ?').pluck();
  const limits = createLimits({
    db: k.db,
    feed: k.feed,
    clock: k.clock,
    bus: k.domainBus,
    covered,
    vault,
    events: k.events,
    agentOf: (runId) => agentOf.get(runId) as string | undefined,
  });
  const budgets = createBudgets({
    db: k.db,
    feed: k.feed,
    events: k.events,
    clock: k.clock,
    ids: k.ids,
    logger: k.logger,
    covered,
    vault,
    cost: deps.cost,
    spend: undefined, // L (wave 2): spend reads as unknown until `usage/spend.ts` lands.
    zone: {
      zone: () => {
        const value = k.settings.get('timezone');
        return typeof value === 'string' && value !== 'auto'
          ? value
          : Intl.DateTimeFormat().resolvedOptions().timeZone;
      },
    },
  });
  const killRef: { current?: KillSwitchService } = {};
  const approvals = createApprovals({
    db: k.db,
    feed: k.feed,
    events: k.events,
    clock: k.clock,
    ids: k.ids,
    logger: k.logger,
    runs: approvalRunsOf(k, deps.engineRuns),
    calls: deps.calls,
    rules: approvalRulesOf(deps.policy),
    log: approvalLogOf(deps.engineRuns),
    vault,
    kill: { isEngaged: () => killRef.current?.isEngaged() ?? false },
    budgets,
    limits: limits.get,
  });
  const killSwitch = createKillSwitch({
    db: k.db,
    feed: k.feed,
    events: k.events,
    clock: k.clock,
    logger: k.logger,
    covered,
    vault,
    runs: {
      pauseAll(tx) {
        const ids = tx.conn
          .prepare(
            `select id from runs where status in
               ('queued', 'held', 'running', 'waiting_approval', 'waiting_input')`,
          )
          .pluck()
          .all() as string[];
        const transitions = deps.engineRuns.get().transitions;
        for (const id of ids) transitions.apply(id, 'kill', 'system', {}, tx);
      },
    },
    approvals: { cancel: (scope, reason, tx) => approvals.cancel(scope, reason, tx) },
    inFlight: deps.inFlight,
    sandbox: { list: deps.sandboxRows },
    integrity: deps.integrity,
    limits: limits.get,
  });
  killRef.current = killSwitch;
  const engaged = killSwitch;
  const host = deps.bridge
    ? createKillSwitchHost({
        killSwitch: engaged,
        bridge: deps.bridge,
        logger: k.logger.child({ module: 'kill-switch' }),
        activity: undefined, // L (wave 2): the tray's activity counts.
      })
    : undefined;
  // Budget levels move with recorded usage (§5.13); with no `Spend` they stay unknown.
  const offUsage = k.domainBus.on('usage.recorded', (event) => budgets.onUsageRecorded(event));
  if (!k.config.safeMode) {
    approvals.start();
    budgets.start();
  }
  const facade: SafetyFacade = { approvals, budgets, limits, killSwitch: engaged };
  return {
    approvals,
    budgets,
    limits,
    killSwitch: engaged,
    facade,
    host,
    stop() {
      offUsage();
      host?.stop();
      approvals.stop();
      budgets.stop();
    },
  };
}

/** The shortcut keys of the kill switch: the user's override, else the catalogue's (L26 §5.4). */
export function killSwitchKeys(overrides: unknown, fallback: readonly string[]): readonly string[] {
  if (typeof overrides === 'object' && overrides !== null && 'kill-switch' in overrides) {
    const keys = (overrides as Record<string, unknown>)['kill-switch'];
    if (Array.isArray(keys) && keys.every((key) => typeof key === 'string')) return keys;
  }
  return fallback;
}
