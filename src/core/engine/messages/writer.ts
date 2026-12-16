import { isId } from '@koda/contracts/ids';
import type { MessageBlockEntity } from '@koda/contracts/entities/message-blocks';
import type { CancelTimer } from '../../kernel';
import { KodaError } from '../../kernel';
import type { WriteTx } from '../../db';
import type { EngineCtx } from '../runs/context';
import type { MessageWriter } from '../runs/ports';
import { requireRun } from '../runs/rows';
import type { OpenBlock } from '../streams/hub';
import { TEXT_BLOCK_CHARS, appendMessage, nextOrd } from './append';

/**
 * Streaming persistence (L06 §5.1, §5.15). Deltas go to the live hub only; the open text block is
 * persisted as `message.block_snapshot` every 500 ms of streaming or every 8 KB of new text, and as
 * `message.block_closed` when it ends. `complete` deletes the message's snapshots in the same
 * transaction as `message.completed`, leaving one `block_closed` per block.
 */

export const SNAPSHOT_MS = 500;
export const SNAPSHOT_BYTES = 8 * 1024;

interface Streaming {
  live: OpenBlock;
  /** Index the next block gets. */
  nextIndex: number;
  /** A text block is open at `live.blockIndex`. */
  textOpen: boolean;
  /** Characters of the open block already in a snapshot. */
  snapshotted: number;
  timer: CancelTimer | undefined;
  /** Offsets of the live-only channels. */
  offsets: Map<string, number>;
}

export function createMessageWriter(ctx: EngineCtx): MessageWriter & {
  /** Completes every streaming message of the run (stop, failure). */
  completeRun(runId: string, status: 'stopped' | 'failed', tx?: WriteTx): void;
} {
  const open = new Map<string, Streaming>();

  const must = (messageId: string): Streaming => {
    const state = open.get(messageId);
    if (!state) throw new KodaError('message.not_found', { params: { id: messageId } });
    return state;
  };

  const snapshot = (state: Streaming) => {
    state.timer?.();
    state.timer = undefined;
    if (!state.textOpen || state.snapshotted === state.live.text.length) return;
    ctx.db.write((tx) => {
      ctx.log.append(tx, state.live.sessionId, {
        type: 'message.block_snapshot',
        principal: 'system',
        runId: state.live.runId,
        messageId: state.live.messageId,
        payload: {
          messageId: state.live.messageId,
          index: state.live.blockIndex,
          block: { type: 'text', markdown: state.live.text },
        },
      });
    });
    state.snapshotted = state.live.text.length;
  };

  const appendClosedText = (tx: WriteTx, state: Streaming) => {
    ctx.log.append(tx, state.live.sessionId, {
      type: 'message.block_closed',
      principal: 'system',
      runId: state.live.runId,
      messageId: state.live.messageId,
      payload: {
        messageId: state.live.messageId,
        index: state.live.blockIndex,
        block: { type: 'text', markdown: state.live.text },
      },
    });
  };

  const closeText = (tx: WriteTx, state: Streaming) => {
    state.timer?.();
    state.timer = undefined;
    if (!state.textOpen) return;
    appendClosedText(tx, state);
    state.textOpen = false;
    state.nextIndex = state.live.blockIndex + 1;
    state.snapshotted = 0;
    state.live.text = '';
  };

  const finish = (tx: WriteTx, messageId: string, status: string) => {
    const state = open.get(messageId);
    if (!state) return;
    if (state.textOpen) appendClosedText(tx, state);
    ctx.log.deleteSnapshots(tx, messageId);
    ctx.log.append(tx, state.live.sessionId, {
      type: 'message.completed',
      principal: 'system',
      runId: state.live.runId,
      messageId,
      payload: { messageId, status },
    });
    // The conversation's preview changed, and search re-reads its messages (L25, S2).
    const conversation = tx.conn
      .prepare('select conversation_id from messages where id = ?')
      .pluck()
      .get(messageId) as string | undefined;
    if (conversation) ctx.touch(tx, conversation);
    // A stop may belong to a larger write. On rollback the existing stream must still be usable.
    tx.afterCommit(() => {
      state.timer?.();
      open.delete(messageId);
      ctx.hub.close(messageId);
    });
  };

  return {
    startAgentMessage(runId, agentId) {
      if (!isId('agt', agentId))
        throw new KodaError('agent.not_found', { params: { id: agentId } });
      return ctx.db.write((tx) => {
        const run = requireRun(tx, runId);
        const messageId = ctx.ids.next('msg');
        appendMessage(
          ctx.log,
          tx,
          run.session_id,
          {
            messageId,
            ord: nextOrd(tx, run.conversation_id),
            author: { kind: 'agent', agentId },
            blocks: [],
            runId,
          },
          'system',
        );
        const earlier = tx.conn
          .prepare("select count(*) from messages where run_id = ? and author_kind = 'agent'")
          .pluck()
          .get(runId) as number;
        if (run.retry_of_run_id && earlier === 1) {
          const old = tx.conn
            .prepare(
              `select id from messages where run_id = ? and author_kind = 'agent'
                 and branch = 'current' and status <> 'superseded' order by ord desc limit 1`,
            )
            .pluck()
            .get(run.retry_of_run_id) as string | undefined;
          if (old) {
            ctx.log.append(tx, run.session_id, {
              type: 'message.superseded',
              principal: 'system',
              runId,
              messageId: old,
              payload: { messageId: old, byMessageId: messageId },
            });
          }
        }
        const live: OpenBlock = {
          messageId,
          sessionId: run.session_id,
          conversationId: run.conversation_id,
          runId,
          agentId,
          blockIndex: 0,
          text: '',
        };
        open.set(messageId, {
          live,
          nextIndex: 0,
          textOpen: false,
          snapshotted: 0,
          timer: undefined,
          offsets: new Map(),
        });
        tx.afterCommit(() => ctx.hub.open(live));
        return messageId;
      });
    },

    delta(messageId, channel, text) {
      const state = must(messageId);
      const { live } = state;
      const afterSeq = ctx.log.lastSeq(live.sessionId);
      if (channel !== 'text') {
        const offset = state.offsets.get(channel) ?? 0;
        state.offsets.set(channel, offset + text.length);
        ctx.hub.delta(live.conversationId, {
          kind: 'delta',
          messageId: live.messageId,
          blockIndex: state.textOpen ? live.blockIndex : state.nextIndex,
          channel,
          offset,
          text,
          afterSeq,
        });
        return;
      }
      let rest = text;
      while (rest.length > 0) {
        if (!state.textOpen) {
          state.textOpen = true;
          live.blockIndex = state.nextIndex;
          live.text = '';
        }
        const room = TEXT_BLOCK_CHARS - live.text.length;
        const piece = rest.slice(0, room);
        rest = rest.slice(piece.length);
        const offset = live.text.length;
        live.text += piece;
        ctx.hub.delta(live.conversationId, {
          kind: 'delta',
          messageId: live.messageId,
          blockIndex: live.blockIndex,
          channel: 'text',
          offset,
          text: piece,
          afterSeq,
        });
        if (live.text.length >= TEXT_BLOCK_CHARS) {
          ctx.db.write((tx) => closeText(tx, state));
        } else if (
          Buffer.byteLength(live.text.slice(state.snapshotted), 'utf8') >= SNAPSHOT_BYTES
        ) {
          snapshot(state);
        } else {
          state.timer ??= ctx.clock.setTimer(SNAPSHOT_MS, () => {
            state.timer = undefined;
            snapshot(state);
          });
        }
      }
    },

    appendBlock(messageId, block: MessageBlockEntity) {
      const state = must(messageId);
      return ctx.db.write((tx) => {
        closeText(tx, state);
        const index = state.nextIndex;
        ctx.log.append(tx, state.live.sessionId, {
          type: 'message.block_closed',
          principal: 'system',
          runId: state.live.runId,
          messageId,
          payload: { messageId, index, block },
        });
        // A tool can add a card after its model step closed, before the next model call.
        // Keep that card in the same span even after another model step has started.
        tx.conn
          .prepare(
            `update steps set blocks_end = ? where blocks_end is not null and id = (
             select id from steps where run_id = ? and message_id = ? and kind = 'model'
             order by ord desc limit 1
           )`,
          )
          .run(index + 1, state.live.runId, messageId);
        state.nextIndex = index + 1;
        return index;
      });
    },

    updateBlock(messageId, index, block, by) {
      ctx.db.write((tx) => {
        const row = tx.conn
          .prepare('select session_id, run_id from messages where id = ?')
          .get(messageId) as { session_id: string; run_id: string | null } | undefined;
        if (!row) throw new KodaError('message.not_found', { params: { id: messageId } });
        ctx.log.append(tx, row.session_id, {
          type: 'message.block_updated',
          principal: 'system',
          runId: row.run_id,
          messageId,
          payload: { messageId, index, block, by },
        });
      });
    },

    discardAttempt(tx, messageId, fromIndex) {
      const state = must(messageId);
      const { live } = state;
      ctx.log.deleteSnapshots(tx, messageId);
      tx.afterCommit(() => {
        state.timer?.();
        state.timer = undefined;
        state.snapshotted = 0;
        state.textOpen = false;
        state.nextIndex = fromIndex;
        state.offsets.clear();
        live.blockIndex = fromIndex;
        live.text = '';
      });
      ctx.log.append(tx, live.sessionId, {
        type: 'message.blocks_discarded',
        principal: 'system',
        runId: live.runId,
        messageId,
        payload: { messageId, fromIndex, reason: 'retry' },
      });
    },

    endStep(tx, messageId) {
      const state = open.get(messageId);
      if (!state) {
        // Stop, kill or quit may have closed the message before the provider unwinds.
        const count = tx.conn
          .prepare('select json_array_length(blocks) from messages where id = ?')
          .pluck()
          .get(messageId) as number | undefined;
        return count ?? null;
      }
      closeText(tx, state);
      return state.nextIndex;
    },

    complete(messageId, status) {
      must(messageId);
      ctx.db.write((tx) => finish(tx, messageId, status));
    },

    completeRun(runId, status, tx) {
      const ids = [...open.values()]
        .filter((state) => state.live.runId === runId)
        .map((state) => state.live.messageId);
      if (ids.length === 0) return;
      ctx.inTx(tx, (inner) => {
        for (const id of ids) finish(inner, id, status);
      });
    },
  };
}
