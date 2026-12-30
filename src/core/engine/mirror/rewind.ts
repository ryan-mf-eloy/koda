import type { Principal } from '@koda/contracts/principal';
import { KodaError } from '../../kernel';
import type { EngineCtx } from '../runs/context';
import { requireIdle } from '../sessions/maintenance';
import { markRewound, seqBefore, validateRewind, type RewindInput } from '../sessions/rewind';
import { openSession } from '../sessions/sessions';
import { activeMirror, hostFor, requireLive } from './open';
import { readMirror } from './rows';

/**
 * `sessions.rewind` on a mirror (L24b §5.24). The files are on the host, so the host goes back
 * first and opens its next session. The mirror of that session goes on here from the same message.
 * What was folded in the old session comes with the log of the host. A session of this Core in the
 * history is folded here.
 */
export function rewindOnHost(ctx: EngineCtx, input: RewindInput, principal: Principal) {
  const mirror = activeMirror(ctx, input.conversationId);
  if (!mirror) return;
  return (async () => {
    requireLive(mirror, 'rewind');
    const { target, chain } = validateRewind(ctx.db, input);
    requireIdle(ctx.db, mirror.id);
    const runs = hostFor(ctx, mirror.host_id, 'rewind', 'up');
    if (ctx.maintenance.has(input.conversationId)) throw new KodaError('conversation.busy');
    ctx.maintenance.add(input.conversationId);
    try {
      const { toMessageId, files, force, expectedConflictDigest } = input;
      const done = await runs.rewind(mirror.id, {
        toMessageId,
        files,
        force,
        expectedConflictDigest,
      });
      if (!done && files === 'restore')
        throw new KodaError('rewind.no_checkpoint', { params: { messageId: target.id } });
      return ctx.db.write((tx) => {
        requireIdle(tx, mirror.id);
        for (const id of chain) {
          const state = readMirror(tx, id)?.sync_state;
          if (state === undefined || state === 'detached')
            markRewound(ctx, tx, id, target, principal);
        }
        const sessionId = openSession(ctx, tx, {
          conversationId: input.conversationId,
          reason: 'rewind',
          seed: 'inherit',
          principal,
          parentSessionId: target.session_id,
          parentSeq: seqBefore(tx, target),
          taintFrom: mirror.id,
          ...(done ? { mirrorOf: done.hostSessionId } : {}),
        });
        const value = {
          sessionId,
          restoredPaths: done?.restoredPaths ?? [],
          skippedPaths: done?.skippedPaths ?? [],
          composerText: target.text,
        };
        return { value, changeSeq: ctx.touch(tx, input.conversationId) };
      });
    } finally {
      ctx.maintenance.delete(input.conversationId);
    }
  })();
}
