import { createHash } from 'node:crypto';
import { KodaError } from '../../kernel';
import type { WorkingCopy } from '../ports';
import type { ProjectsDeps } from './ports';
import type { RestoreInput } from './checkpoints';
import { commands, contained, paths, hash } from './shared';

export async function changes(d: ProjectsDeps, w: WorkingCopy, from: string, to: string) {
  const run = commands(d, w.root);
  const out = await run(
    [
      'diff-tree',
      '--no-renames',
      '--raw',
      '--no-abbrev',
      '-r',
      '-z',
      d.git.oid(from, w.format),
      d.git.oid(to, w.format),
      '--',
    ],
    { maxBytes: 32 * 1024 * 1024 },
  );
  const records = out.data.split('\0');
  const result = new Map<string, { mode: string; oid: string | null }>();
  for (let i = 0; i < records.length - 1; i += 2) {
    const m = /^:[0-7]{6} ([0-7]{6}) [a-f0-9]+ ([a-f0-9]+) [ADMT]$/.exec(records[i] ?? '');
    const path = records[i + 1];
    if (!m?.[1] || !m[2] || !path) throw new KodaError('rewind.no_checkpoint');
    result.set(path, { mode: m[1], oid: m[1] === '000000' ? null : d.git.oid(m[2], w.format) });
  }
  return result;
}
async function read(d: ProjectsDeps, w: WorkingCopy, path: string) {
  const file = await contained(d, w.root, path);
  const stat = await d.workspace.lstat(file);
  if (!stat) return null;
  if (stat.kind !== 'file') throw new KodaError('code.path_denied');
  const bytes = await d.workspace.readFile(file);
  const oid = createHash(w.format)
    .update('blob ' + bytes.byteLength + '\0')
    .update(bytes)
    .digest('hex');
  return {
    oid,
    mode: stat.mode & 0o111 ? '100755' : '100644',
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}
export async function restore(
  d: ProjectsDeps,
  w: WorkingCopy,
  ref: string,
  input: RestoreInput,
  index: string,
) {
  const run = commands(d, w.root, undefined, index);
  const start = await run(['rev-parse', '--verify', '--quiet', ref + '^{tree}'], {
    acceptExit: [0, 1],
  });
  if (start.exitCode) throw new KodaError('rewind.no_checkpoint');
  const from = d.git.oid(start.text, w.format);
  const pair = d.db.conn
    .prepare(
      `select 1 from checkpoints c join checkpoints e on c.worktree_id=e.worktree_id
    where c.kind='git' and e.kind='git' and c.pruned_at is null and e.pruned_at is null
    and c.worktree_id=? and c.ref=? and c.tree_sha=? and e.end_tree_sha=? limit 1`,
    )
    .get(w.worktreeId, ref, from, input.endTreeSha);
  if (!pair) throw new KodaError('rewind.no_checkpoint');
  const delta = await changes(d, w, from, input.endTreeSha);
  const selected = [...new Set(input.paths)].filter((path) => delta.has(path)).sort();
  if (!selected.length) return;
  await run(['read-tree', input.endTreeSha]);
  async function review() {
    const conflicts: string[] = [];
    const observations = [];
    for (const path of selected) {
      const current = await read(d, w, path),
        expected = delta.get(path);
      observations.push([path, current]);
      if (
        (current?.oid ?? null) !== expected?.oid ||
        (current && d.workspace.platform !== 'win32' && current.mode !== expected?.mode)
      )
        conflicts.push(path);
    }
    const digest = hash([w.worktreeId, ref, from, input.endTreeSha, observations]);
    const preview = conflicts
      .slice(0, 20)
      .map((p) => p.replaceAll('\n', '\\n').replaceAll('\r', '\\r'));
    while (preview.join('\n').length > 4096) preview.pop();
    return { digest, count: conflicts.length, shown: preview.length, paths: preview.join('\n') };
  }
  const params = await review();
  if (
    (params.count && (!input.force || !input.expectedConflictDigest)) ||
    (input.expectedConflictDigest !== undefined && input.expectedConflictDigest !== params.digest)
  )
    throw new KodaError('rewind.conflict', { params });
  const fresh = await review();
  if (fresh.digest !== params.digest) throw new KodaError('rewind.conflict', { params: fresh });
  await run(
    ['restore', '--worktree', '--source=' + from, '--pathspec-from-file=-', '--pathspec-file-nul'],
    paths(selected),
  );
}
