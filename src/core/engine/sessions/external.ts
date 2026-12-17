import type { CliRequest } from '../cli/ports';
import type { Id } from '@koda/contracts/ids';
import type { WriteTx } from '../../db';
import { KodaError } from '../../kernel';
import { appendMessage, nextOrd } from '../messages/append';
import { enqueueRun } from '../queue/enqueue';
import type { EngineCtx } from '../runs/context';
import type { RunAgent } from '../runs/ports';
import { ensureActive } from './sessions';
import {
  parseDelivery,
  threadKey,
  type ExternalDelivery,
  type ExternalAuthority,
} from './delivery-input';
import { bindThread, requireAccount, refuseThread } from './external-thread';
import { createGroupContext } from './group-context';

interface Receipt {
  conversationId: Id<'cnv'>;
  runId: Id<'run'>;
  messageId: Id<'msg'>;
}

function replay(tx: WriteTx, key: string, deliveryId: string) {
  return tx.conn
    .prepare(
      `select conversation_id as conversationId,run_id as runId,message_id as messageId
 from engine_external_deliveries where thread_key=? and delivery_id=?`,
    )
    .get(key, deliveryId) as Receipt | undefined;
}

export function createExternalDelivery(ctx: EngineCtx) {
  const group = createGroupContext(ctx);

  function deliver(raw: ExternalDelivery, authority: ExternalAuthority) {
    const input = parseDelivery(raw);
    let rejected: CliRequest | undefined;
    try {
      return ctx.db.write((tx) => {
        if (ctx.killSwitch.isEngaged()) throw new KodaError('guardrail.killed');
        const binding = authority.resolve(input);
        if (input.kind === 'bridge') requireAccount(tx, input.accountId, binding?.agentId);
        if (!binding) {
          if (input.kind === 'bridge') group.receive(tx, input);
          return { status: 'dropped', reason: 'unpaired' } as const;
        }
        if (binding.allowed !== true) return { status: 'dropped', reason: 'audience' } as const;
        const agent = ctx.agents.get(binding.agentId);
        if (!agent || agent.state !== 'active') refuseThread();
        return accept(tx, input, agent, binding.owner, (request) => {
          rejected = request;
          throw new KodaError('runtime.blocked_by_policy');
        });
      });
    } catch (error) {
      if (!rejected || !(error instanceof KodaError) || error.code !== 'runtime.blocked_by_policy')
        throw error;
      // Denial rolls back the hidden conversation, user text, receipt and queue entry together.
      const request = rejected;
      ctx.db.write((tx) => ctx.cli?.dropped(request, tx));
      return { status: 'dropped', reason: 'audience' } as const;
    }
  }

  function accept(
    tx: WriteTx,
    input: ExternalDelivery,
    agent: RunAgent,
    owner: boolean,
    deny: (request: CliRequest) => never,
  ) {
    const source = input.kind === 'bridge' && owner === true ? 'owner' : 'external';
    const key = threadKey(input);
    const conversationId = bindThread(ctx, tx, input, key, agent, source);
    const prior = replay(tx, key, input.deliveryId);
    if (prior) return { status: 'duplicate', ...prior } as const;
    ctx.messageFits?.(input.text, agent);
    const principal =
      input.kind === 'bridge' ? 'system' : (`webhook:${input.automationId}` as const);
    const session = ensureActive(ctx, tx, conversationId, principal);
    const messageId = ctx.ids.next('msg');
    appendMessage(
      ctx.log,
      tx,
      session.id,
      {
        messageId,
        ord: nextOrd(tx, conversationId),
        author: { kind: 'user' },
        blocks: [{ type: 'text', markdown: input.text }],
      },
      principal,
    );
    const runId = enqueueRun(ctx, tx, {
      sessionId: session.id,
      conversationId,
      agent,
      principal,
      trigger: input.kind === 'bridge' ? 'channel' : 'automation',
      inputMessageId: messageId,
      unattended: true,
      delivery: { key, source, deny },
    });
    tx.conn
      .prepare(
        `insert into engine_external_deliveries(thread_key,delivery_id,conversation_id,run_id,message_id,instruction_source)
 values(?,?,?,?,?,?)`,
      )
      .run(key, input.deliveryId, conversationId, runId, messageId, source);
    if (input.kind === 'bridge') group.receive(tx, input, runId);
    if (source === 'external' || (input.kind === 'bridge' && input.group)) {
      if (!ctx.taint.raise) refuseThread();
      ctx.taint.raise(session.id, 'tainted', 'delivery', tx);
    }
    return { status: 'queued', conversationId, runId, messageId } as const;
  }
  return {
    deliver,
    triggerPayload: group.triggerPayload,
    finish: group.finish,
    start: group.start,
    stop: group.stop,
    disconnect(accountId: string, tx?: WriteTx) {
      ctx.inTx(tx, (inner) => group.disconnect(inner, accountId));
    },
  };
}
