import type { Principal } from '@koda/contracts/principal';
import type { KodaInputs } from '@koda/contracts/rpc';
import {
  createAgentInputs,
  type AgentInputs,
  settingsExpiry,
  type AgentInputsService,
  type RunFacts,
  type SessionEventSink,
} from '../../tools';
import type { AgentForms } from '../../secrets';
import type { ToolInputsFacade } from '../routes/tools';
import { late, type Late } from './late';
import type { Kernel } from './types';

/**
 * Step 5 of the M3 breakdown §2.5, package U's part: the agent inputs behind `toolInputs.answer`
 * (L08 §3.2). Requests are opened by `ask_user` / `request_decision`, which T's registry runs; the
 * session log they append to is S's, set on `sessionLog` when S is composed. Until then no run
 * exists, so no request can be pending and every answer is `tool.input_not_pending`.
 */
export interface ToolInputsModule {
  inputs: AgentInputsService & AgentInputs;
  facade: ToolInputsFacade;
  sessionLog: Late<SessionEventSink>;
}

/** Run facts read from the `runs` rows (L06 §2), which outlive a restart. */
export function runFactsOverDb(k: Pick<Kernel, 'db'>): RunFacts {
  const select = k.db.conn.prepare('select session_id, conversation_id from runs where id = ?');
  return {
    facts(runId) {
      const row = select.get(runId) as { session_id: string; conversation_id: string } | undefined;
      return row ? { sessionId: row.session_id, conversationId: row.conversation_id } : undefined;
    },
  };
}

/** Sends the answer to the host whose agent asked. Undefined for a question of this computer. */
export type ReplyThere = (
  input: KodaInputs['toolInputs']['answer'],
  by: Principal,
) => Promise<void> | undefined;

export function buildToolInputs(
  k: Kernel,
  forms: AgentForms,
  replyThere: ReplyThere = () => undefined,
): ToolInputsModule {
  const sessionLog = late<SessionEventSink>('session-log');
  const inputs = createAgentInputs({
    db: k.db,
    feed: k.feed,
    clock: k.clock,
    ids: k.ids,
    events: { append: (tx, event) => sessionLog.get().append(tx, event) },
    runs: runFactsOverDb(k),
    expiry: settingsExpiry(k.settings),
  });
  const facade: ToolInputsFacade = {
    async answer(input: KodaInputs['toolInputs']['answer'], principal: Principal) {
      const there = replyThere(input, principal);
      if (!there) {
        const { requestId, optionId, values } = input;
        return inputs.answer(
          {
            requestId,
            ...(optionId !== undefined ? { optionId } : {}),
            ...(values !== undefined ? { values } : {}),
          },
          principal,
        );
      }
      await there;
      return { value: { ok: true as const }, changeSeq: k.feed.head() };
    },
  };
  return {
    inputs: {
      ...inputs,
      cancelForRun(runId, tx) {
        return inputs.cancelForRun(runId, tx) + forms.cancelForRun(runId, tx);
      },
    },
    facade,
    sessionLog,
  };
}
