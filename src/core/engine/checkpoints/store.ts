import { KodaError } from '../../kernel';
import type { WriteTx } from '../../db';
import type { EngineCtx } from '../runs/context';
import type { CheckpointStore, RewindFiles } from '../runs/ports';

/**
 * Preimage checkpoints (L06 §2.6, §5.13; M3 Q10): one `preimage` checkpoint per run, opened at the
 * run's first file write; each path keeps the content before the run's first write to it and the
 * sha256 after its last write. `planRestore` computes the preimage restore of §5.13 step 4.
 */

function checkpointOf(ctx: EngineCtx, tx: WriteTx, runId: string): string {
  const found = tx.conn
    .prepare("select id from checkpoints where run_id = ? and kind = 'preimage'")
    .pluck()
    .get(runId) as string | undefined;
  if (found) return found;
  const run = tx.conn.prepare('select session_id from runs where id = ?').get(runId) as
    { session_id: string } | undefined;
  if (!run) throw new KodaError('run.not_found', { params: { id: runId } });
  const id = ctx.ids.next('chk');
  tx.conn
    .prepare(
      `insert into checkpoints (id, session_id, run_id, kind, status, created_at)
       values (?, ?, ?, 'preimage', 'ok', ?)`,
    )
    .run(id, run.session_id, runId, ctx.clock.now());
  return id;
}

export function createCheckpointStore(ctx: EngineCtx): CheckpointStore {
  return {
    recordPreimage(tx, input) {
      const checkpoint = checkpointOf(ctx, tx, input.runId);
      tx.conn
        .prepare(
          `insert into file_preimages (checkpoint_id, path, blob_id, mode) values (?, ?, ?, ?)
           on conflict (checkpoint_id, path) do nothing`,
        )
        .run(checkpoint, input.path, input.blobId, input.mode);
    },
    recordAfter(tx, input) {
      const checkpoint = checkpointOf(ctx, tx, input.runId);
      tx.conn
        .prepare('update file_preimages set after_sha256 = ? where checkpoint_id = ? and path = ?')
        .run(input.sha256, checkpoint, input.path);
    },
  };
}

export interface RestorePlan {
  path: string;
  blobId: string | null;
  mode: number | null;
  expectedSha256: string | null;
}

/** §5.13 step 4, preimage case, over the given runs (oldest first). */
export function planRestore(tx: Pick<WriteTx, 'conn'>, runIds: readonly string[]): RestorePlan[] {
  const rows = tx.conn
    .prepare(
      `select p.path, p.blob_id, p.mode, p.after_sha256, r.queue_ord, r.queued_at
         from file_preimages p
         join checkpoints c on c.id = p.checkpoint_id
         join runs r on r.id = c.run_id
        where c.run_id in (select value from json_each(?)) and c.status = 'ok'
        order by r.queued_at, r.queue_ord`,
    )
    .all(JSON.stringify(runIds)) as {
    path: string;
    blob_id: string | null;
    mode: number | null;
    after_sha256: string | null;
  }[];
  const plan = new Map<string, RestorePlan>();
  for (const row of rows) {
    const known = plan.get(row.path);
    if (known) known.expectedSha256 = row.after_sha256;
    else {
      plan.set(row.path, {
        path: row.path,
        blobId: row.blob_id,
        mode: row.mode,
        expectedSha256: row.after_sha256,
      });
    }
  }
  return [...plan.values()];
}

/** Conflicting paths of a plan (current content differs from the last recorded write). */
export async function conflictsOf(files: RewindFiles, plan: readonly RestorePlan[]) {
  const out: string[] = [];
  for (const item of plan) {
    if ((await files.currentSha256(item.path)) !== item.expectedSha256) out.push(item.path);
  }
  return out;
}
