import * as z from 'zod';
import { GitOidSchema } from '@koda/contracts/entities/code';
import type { GitCheckpoint } from '../../code';
import { KodaError } from '../../kernel';
import type { EngineCtx } from '../runs/context';

const KEEP_MS = 14 * 86400000;
const KEEP_COUNT = 200;
const skippedSchema = z.array(z.strictObject({ path: z.string(), size: z.int().nonnegative() }));

export interface GitRun {
  id: string;
  worktreeId: string;
  sessionId: string;
  mode: string;
}

interface Row {
  id: string;
  run_id: string;
  ref: string | null;
  tree_sha: string | null;
  end_ref: string | null;
  end_tree_sha: string | null;
  skipped_paths: string;
  status: 'skipped' | 'ok';
}

export function noCheckpoint(messageId: string) {
  return new KodaError('rewind.no_checkpoint', { params: { messageId } });
}

export function gitStore(ctx: EngineCtx) {
  const { db, ids, clock } = ctx;
  const target = db.conn
    .prepare(`SELECT r.id,r.session_id AS sessionId,r.permission_mode AS mode,c.worktree_id AS worktreeId
  FROM runs r JOIN conversations c ON c.id=r.conversation_id
  WHERE r.id=? AND c.worktree_id IS NOT NULL`);
  const existing = db.conn.prepare(
    "SELECT * FROM checkpoints WHERE kind='git' AND run_id=? AND worktree_id=?",
  );
  const current = (run: GitRun) =>
    existing.get(run.id, run.worktreeId) as (Row & { pruned_at: number | null }) | undefined;
  const resolve = (id: string) => target.get(id) as GitRun | undefined;

  function resumed(run: GitRun) {
    const row = current(run);
    if (!row) return false;
    if (row.end_tree_sha && row.pruned_at === null)
      db.write(({ conn }) =>
        conn
          .prepare('UPDATE checkpoints SET end_tree_sha=NULL,end_ref=NULL WHERE id=?')
          .run(row.id),
      );
    return true;
  }

  function start(run: GitRun, snapshot: GitCheckpoint | null) {
    db.write(({ conn }) => {
      if (resolve(run.id)?.worktreeId !== run.worktreeId)
        throw new KodaError('code.worktree_not_found');
      conn
        .prepare(
          `INSERT INTO checkpoints(id,session_id,run_id,kind,worktree_id,ref,tree_sha,skipped_paths,status,created_at)
     VALUES(?,?,?,'git',?,?,?,?,?,?)`,
        )
        .run(
          ids.next('chk'),
          run.sessionId,
          run.id,
          run.worktreeId,
          snapshot?.ref ?? null,
          snapshot?.treeSha ?? null,
          JSON.stringify(snapshot?.skipped ?? []),
          snapshot ? 'ok' : 'skipped',
          clock.now(),
        );
    });
  }

  function finish(run: GitRun, snapshot: GitCheckpoint | null) {
    db.write(({ conn }) => {
      const row = current(run);
      if (!row || row.pruned_at !== null) return;
      const skipped = new Map(
        skippedSchema.parse(JSON.parse(row.skipped_paths)).map((f) => [f.path, f]),
      );
      for (const file of snapshot?.skipped ?? []) skipped.set(file.path, file);
      conn
        .prepare(
          `UPDATE checkpoints SET end_tree_sha=?,end_ref=?,status=?,skipped_paths=? WHERE id=?`,
        )
        .run(
          snapshot?.treeSha ?? null,
          snapshot?.ref ?? null,
          snapshot ? row.status : 'skipped',
          JSON.stringify([...skipped.values()]),
          row.id,
        );
      const now = clock.now();
      conn
        .prepare(
          `UPDATE checkpoints SET pruned_at=? WHERE session_id=? AND kind='git' AND pruned_at IS NULL
     AND (created_at<? OR id IN (SELECT id FROM checkpoints WHERE session_id=? AND kind='git' AND pruned_at IS NULL
       ORDER BY created_at DESC,id DESC LIMIT -1 OFFSET ?))`,
        )
        .run(now, run.sessionId, now - KEEP_MS, run.sessionId, KEEP_COUNT);
    });
  }

  function restoreRange(worktreeId: string, runs: string[], messageId: string) {
    const rows = db.conn
      .prepare(
        `SELECT c.*,r.input_message_id,(c.pruned_at IS NULL AND c.created_at>=?) AS retained
   FROM json_each(?) i JOIN runs r ON r.id=i.value
   JOIN checkpoints c ON c.run_id=r.id AND c.session_id=r.session_id
   WHERE c.kind='git' AND c.worktree_id=?
   ORDER BY i.key,c.created_at,c.id`,
      )
      .all(clock.now() - KEEP_MS, JSON.stringify(runs), worktreeId) as (Row & {
      input_message_id: string;
      retained: number;
    })[];
    // A retry reuses its input. Filtering expired starts in SQL would silently select the retry.
    const first = rows[0];
    const last = rows.findLast((row) => row.retained && row.end_tree_sha !== null);
    if (
      !first?.retained ||
      first.input_message_id !== messageId ||
      first.status !== 'ok' ||
      !first.ref ||
      !first.tree_sha ||
      !last?.end_tree_sha
    )
      throw noCheckpoint(messageId);
    const from = GitOidSchema.safeParse(first.tree_sha);
    const to = GitOidSchema.safeParse(last.end_tree_sha);
    if (!from.success || !to.success || from.data.length !== to.data.length)
      throw noCheckpoint(messageId);
    return { ref: first.ref, from: from.data, to: to.data };
  }

  function forkSource(worktreeId: string, messageId: string) {
    const message = db.conn
      .prepare(
        `SELECT m.session_id,c.ref,c.end_ref,m.author_kind FROM messages m
    JOIN conversations p ON p.id=m.conversation_id
    LEFT JOIN runs r ON r.conversation_id=p.id AND (r.id=m.run_id OR r.input_message_id=m.id)
    LEFT JOIN checkpoints c ON c.run_id=r.id AND c.worktree_id=p.worktree_id AND c.status='ok'
      AND c.pruned_at IS NULL AND c.created_at>=?
    WHERE m.id=? AND p.worktree_id=? AND m.status='complete' AND m.branch='current'
    ORDER BY r.queue_ord,r.id LIMIT 1`,
      )
      .get(clock.now() - KEEP_MS, messageId, worktreeId) as
      | { session_id: string; ref: string | null; end_ref: string | null; author_kind: string }
      | undefined;
    if (!message) throw new KodaError('fork.invalid_point', { params: { messageId } });
    return {
      sessionId: message.session_id,
      ref: message.author_kind === 'agent' ? message.end_ref : message.ref,
    };
  }

  return { resolve, current, resumed, start, finish, restoreRange, forkSource };
}
