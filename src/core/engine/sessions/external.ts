import type { CliRequest } from '../cli/ports';
import type { Id } from '@koda/contracts/ids';
import type { WriteTx } from '../../db';
import { KodaError } from '../../kernel';
import { attendedRun } from '../queue/check-run';
import type { RunProvenance } from '../queue/ports';
import { prepareWorkRun } from '../queue/work-run';
import type { EngineCtx } from '../runs/context';
import type { RunAgent } from '../runs/ports';
import {
  parseDelivery,
  threadKey,
  type DeliveryDrop,
  type DeliveryResult,
  type ExternalDelivery,
  type ExternalAuthority,
} from './delivery-input';
import {
  chosenModel,
  createThread,
  findThread,
  keepModel,
  requireAccount,
  refuseThread,
} from './external-thread';
import { createGroupContext } from './group-context';

function provenance(input: ExternalDelivery, source: 'owner' | 'external'): RunProvenance {
  const run = attendedRun('channel', 'system');
  if (input.kind === 'bridge') return { ...run, unattended: true, instructionSource: source };
  return {
    ...run,
    trigger: input.automationId.startsWith('rtn_') ? 'routine' : 'automation',
    principal: input.principal,
    unattended: true,
    instructionSource: source,
    chainDepth: input.chainDepth,
    automationRunId: input.automationRunId,
  };
}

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

const dropped = (reason: DeliveryDrop) => ({ status: 'dropped', reason }) as const;

export function createExternalDelivery(ctx: EngineCtx) {
  const group = createGroupContext(ctx);

  /** An expected refusal is a result (R4125). An envelope that does not fit its thread throws. */
  function deliver(raw: ExternalDelivery, authority: ExternalAuthority, outer?: WriteTx) {
    const input = parseDelivery(raw);
    return ctx.inTx(outer, (tx): DeliveryResult => {
      const binding = authority.resolve(input);
      if (input.kind === 'bridge') requireAccount(tx, input.accountId, binding?.agentId);
      const killed = ctx.killSwitch.isEngaged();
      if (!binding) {
        if (input.kind === 'bridge' && !killed) group.receive(tx, input);
        return dropped('unpaired');
      }
      if (killed) return dropped('kill-switch');
      const agent = ctx.agents.get(binding.agentId);
      if (!agent) refuseThread();
      if (agent.state === 'archived') return dropped('agent-archived');
      if (binding.allowed !== true) return dropped('audience');
      return accept(tx, input, agent, binding.owner === true);
    });
  }

  function accept(
    tx: WriteTx,
    input: ExternalDelivery,
    agent: RunAgent,
    owner: boolean,
  ): DeliveryResult {
    const source = input.kind === 'bridge' && owner ? 'owner' : 'external';
    const key = threadKey(input);
    const found = findThread(tx, input, key, agent, source);
    const prior = replay(tx, key, input.deliveryId);
    if (prior) return { status: 'duplicate', ...prior };
    const conversationId = found ?? ctx.ids.next('cnv');
    const model = chosenModel(tx, input);
    if (found) keepModel(tx, found, input, model);
    let rejected: CliRequest | undefined;
    const deny = (request: CliRequest): never => {
      rejected = request;
      throw new KodaError('runtime.blocked_by_policy');
    };
    let write: ReturnType<typeof prepareWorkRun>;
    try {
      write = prepareWorkRun(
        ctx,
        tx,
        {
          ...provenance(input, source),
          agentId: agent.id,
          conversationId,
          session: 'active',
          taint:
            source === 'external' || (input.kind === 'bridge' && input.group) ? ['delivery'] : [],
          message: { author: { kind: 'user' }, blocks: [{ type: 'text', markdown: input.text }] },
          idempotencyKey: null,
        },
        {
          ...(found
            ? {}
            : { create: () => createThread(ctx, tx, input, { id: conversationId, key, agent }) }),
          delivery: { key, deny, ...(model ? { model } : {}) },
        },
      );
    } catch (error) {
      if (!rejected) throw error;
      ctx.cli?.dropped(rejected, tx);
      return dropped('audience');
    }
    const { runId, messageId } = write();
    tx.conn
      .prepare(
        `insert into engine_external_deliveries(thread_key,delivery_id,conversation_id,run_id,message_id,instruction_source)
 values(?,?,?,?,?,?)`,
      )
      .run(key, input.deliveryId, conversationId, runId, messageId, source);
    if (input.kind === 'bridge') group.receive(tx, input, runId);
    return { status: 'queued', conversationId, runId, messageId };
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
