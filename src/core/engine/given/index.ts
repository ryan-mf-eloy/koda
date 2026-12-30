import type { LinkInput } from '@koda/contracts/link/run-bundle';
import type { PermissionMode } from '@koda/contracts/entities/common';
import type { Principal } from '@koda/contracts/principal';
import type { WriteTx } from '../../db';
import { capForPrincipal } from '../queue/check-run';
import type { RunCommands } from '../runs/commands';
import type { EngineCtx } from '../runs/context';
import type { RunTransitions } from '../runs/ports';
import { hasUnknownStep, NON_TERMINAL_SQL, requireRun } from '../runs/rows';
import { closeSession } from '../sessions/sessions';
import { seedHistory, type HistoryMessage } from './history';
import { appendGiven, startGivenRun, type GivenRun } from './start';

const LISTENS: ReadonlySet<string> = new Set(['running', 'waiting_approval', 'waiting_input']);

/** The engine of a host, as the desktop that it serves works with it (L24b §5.15, §5.24). */
export function createGivenRuns(
  ctx: EngineCtx,
  transitions: RunTransitions,
  commands: Pick<RunCommands, 'stop'>,
) {
  return {
    start: (tx: WriteTx, input: GivenRun) => startGivenRun(ctx, tx, input, ctx.mirrorFiles),
    seed: (
      tx: WriteTx,
      given: { conversationId: string; messages: readonly HistoryMessage[]; principal: Principal },
    ) => seedHistory(ctx, tx, given, ctx.mirrorFiles),

    /** A word to a run at work. False when it can take none: the desktop queues it then. */
    steer(tx: WriteTx, runId: string, input: LinkInput, principal: Principal): boolean {
      const run = requireRun(tx, runId);
      const mode = run.permission_mode as PermissionMode;
      if (!LISTENS.has(run.status) || capForPrincipal(mode, principal) !== mode) return false;
      if (run.runtime !== 'native' && !ctx.cli?.canSteer(runId)) return false;
      transitions.apply(
        runId,
        'steer',
        principal,
        { steerMayJoin: true, unknownPending: hasUnknownStep(tx, runId) },
        tx,
      );
      const { messageId } = input;
      appendGiven(
        ctx,
        tx,
        {
          ...{ sessionId: run.session_id, conversationId: run.conversation_id },
          ...{ input, principal, nextOrd: 1, joins: runId },
        },
        ctx.mirrorFiles,
      );
      ctx.log.append(tx, run.session_id, {
        type: 'run.steered',
        ...{ principal, runId, messageId },
        payload: { runId, messageId },
      });
      ctx.touch(tx, run.conversation_id, run.agent_id);
      return true;
    },

    /** The desktop left the session. What still runs in it ends with it. */
    close(tx: WriteTx, sessionId: string, principal: Principal): void {
      const live = tx.conn
        .prepare(`select id from runs where session_id = ? and status in ${NON_TERMINAL_SQL}`)
        .pluck()
        .all(sessionId) as string[];
      for (const runId of live) commands.stop({ runId }, principal, tx);
      closeSession(ctx, tx, sessionId, principal);
    },
  };
}

export type GivenRuns = ReturnType<typeof createGivenRuns>;
export type { GivenRun, HistoryMessage };
