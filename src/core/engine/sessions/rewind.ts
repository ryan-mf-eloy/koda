import type { Principal } from '@koda/contracts/principal';
import { KodaError } from '../../kernel';
import type { Db, WriteTx } from '../../db';
import { conflictsOf, planRestore } from '../checkpoints/store';
import { requireMessage, type MessageRow } from '../messages/rows';
import type { EngineCtx } from '../runs/context';
import { requireConversation, requireIdle } from './maintenance';
import { activeSession, openSession, readSession } from './sessions';

/**
 * `sessions.rewind` (L06 §5.6, §5.13). The target is a user message of the current branch in the
 * active session or in an ancestor of its `inherit` chain (else `rewind.invalid_point`, criterion
 * 71). The active session closes and an `inherit` session opens under the session holding the
 * target, `parent_seq` just before it; the messages from the target on are marked `rewound` with a
 * `messages.rewound` event in each session that holds some (so a per-session rebuild reproduces
 * them). With `files: 'restore'` the preimages of the target run and every later run are written
 * back first; a path changed since fails `rewind.conflict` unless `force`.
 */

export interface RewindInput {
  conversationId: string;
  toMessageId: string;
  files: 'restore' | 'keep';
  force?: boolean | undefined;
}

/** The active session and its `inherit` ancestors, newest first. */
function inheritChain(db: Pick<Db, 'conn'>, conversationId: string): string[] {
  const out: string[] = [];
  let session = activeSession(db, conversationId);
  while (session && !out.includes(session.id)) {
    out.push(session.id);
    session =
      session.seed === 'inherit' && session.parent_session_id
        ? readSession(db, session.parent_session_id)
        : undefined;
  }
  return out;
}

function validate(
  db: Pick<Db, 'conn'>,
  input: RewindInput,
): { target: MessageRow; chain: string[] } {
  const target = requireMessage(db, input.toMessageId);
  const chain = inheritChain(db, input.conversationId);
  if (
    target.conversation_id !== input.conversationId ||
    target.author_kind !== 'user' ||
    target.branch !== 'current' ||
    target.status === 'deleted' ||
    !chain.includes(target.session_id)
  ) {
    throw new KodaError('rewind.invalid_point', { params: { messageId: input.toMessageId } });
  }
  return { target, chain };
}

function laterRuns(db: Pick<Db, 'conn'>, chain: string[], target: MessageRow): string[] {
  return db.conn
    .prepare(
      `select id from runs where session_id in (select value from json_each(?))
          and (input_message_id = ? or queued_at > ?)
        order by queued_at, queue_ord`,
    )
    .pluck()
    .all(JSON.stringify(chain), target.id, target.created_at) as string[];
}

function commit(ctx: EngineCtx, tx: WriteTx, input: RewindInput, principal: Principal) {
  const { target, chain } = validate(tx, input);
  const active = chain[0];
  if (active) requireIdle(tx, active);
  const createdSeq = tx.conn
    .prepare(
      `select seq from session_events
        where session_id = ? and message_id = ? and type = 'message.created'`,
    )
    .pluck()
    .get(target.session_id, target.id) as number | undefined;
  for (const sessionId of chain) {
    const affected = tx.conn
      .prepare(
        `select 1 from messages where session_id = ? and ord >= ? and branch = 'current' limit 1`,
      )
      .get(sessionId, target.ord);
    if (affected) {
      ctx.log.append(tx, sessionId, {
        type: 'messages.rewound',
        principal,
        payload: { fromOrd: target.ord },
      });
    }
  }
  const sessionId = openSession(ctx, tx, {
    conversationId: input.conversationId,
    reason: 'rewind',
    seed: 'inherit',
    principal,
    parentSessionId: target.session_id,
    parentSeq: Math.max(0, (createdSeq ?? 1) - 1),
    ...(active ? { taintFrom: active } : {}),
  });
  return { sessionId, composerText: target.text, changeSeq: ctx.touch(tx, input.conversationId) };
}

export async function rewind(ctx: EngineCtx, input: RewindInput, principal: Principal) {
  const conv = requireConversation(ctx.db, input.conversationId);
  if (conv.origin === 'import') throw new KodaError('conversation.read_only');
  const { target, chain } = validate(ctx.db, input);
  let restoredPaths: string[] = [];
  if (input.files === 'restore') {
    const runs = laterRuns(ctx.db, chain, target);
    const checkpointed = ctx.db.conn
      .prepare(
        "select 1 from checkpoints where run_id in (select value from json_each(?)) and status = 'ok'",
      )
      .get(JSON.stringify(runs));
    const files = ctx.rewindFiles;
    if (!checkpointed || !files) {
      throw new KodaError('rewind.no_checkpoint', { params: { messageId: target.id } });
    }
    const plan = planRestore(ctx.db, runs);
    const conflicts = await conflictsOf(files, plan);
    if (conflicts.length > 0 && !input.force) {
      throw new KodaError('rewind.conflict', {
        params: { paths: conflicts.slice(0, 20).join('\n') },
      });
    }
    for (const item of plan) await files.restore(item.path, item.blobId, item.mode);
    restoredPaths = plan.map((item) => item.path);
  }
  const done = ctx.db.write((tx) => commit(ctx, tx, input, principal));
  return {
    value: { sessionId: done.sessionId, restoredPaths, composerText: done.composerText },
    changeSeq: done.changeSeq,
  };
}
