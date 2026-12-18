import { createHash } from 'node:crypto';
import { KodaError } from '../../kernel';
import type { WorkingCopy } from '../ports';
import type { ProjectsDeps } from './ports';
import type { RestoreInput } from './checkpoints';
import { commands, contained, paths, hash } from './shared';
import { checkpointStart, eligiblePaths } from './checkpoint-exclusions';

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
  const result = new Map<string, { mode: string; oid: string | null; created: boolean }>();
  for (let i = 0; i < records.length - 1; i += 2) {
    const m = /^:[0-7]{6} ([0-7]{6}) [a-f0-9]+ ([a-f0-9]+) ([ADMT])$/.exec(records[i] ?? '');
    const path = records[i + 1];
    if (!m?.[1] || !m[2] || !path) throw new KodaError('rewind.no_checkpoint');
    result.set(path, {
      created: m[3] === 'A',
      mode: m[1],
      oid: m[1] === '000000' ? null : d.git.oid(m[2], w.format),
    });
  }
  return result;
}
async function read(
  d: ProjectsDeps,
  w: WorkingCopy,
  path: string,
  expected: string | null,
  run: ReturnType<typeof commands>,
) {
  const file = await contained(d, w.root, path);
  const stat = await d.workspace.lstat(file);
  if (!stat) return null;
  if (stat.kind !== 'file') throw new KodaError('code.path_denied');
  const bytes = await d.workspace.readFile(file);
  const raw = createHash(w.format)
    .update('blob ' + bytes.byteLength + '\0')
    .update(bytes)
    .digest('hex');
  const oid =
    !expected || raw === expected
      ? raw
      : d.git.oid(
          (await run(['hash-object', '--stdin', '--path=' + path], { stdin: bytes })).text,
          w.format,
        );
  return {
    oid,
    mode: stat.mode & 0o111 ? '100755' : '100644',
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}
function requiresConfirmation(input: RestoreInput, count: number, digest: string) {
  if (input.expectedConflictDigest !== undefined && input.expectedConflictDigest !== digest)
    return true;
  return count > 0 && (!input.force || !input.expectedConflictDigest);
}

export async function restore(
  d: ProjectsDeps,
  w: WorkingCopy,
  ref: string,
  input: RestoreInput,
  index: string,
) {
  const run = commands(d, w.root, undefined, index);
  const { tree: from, excluded } = await checkpointStart(d, w, ref);
  const pair = d.db.conn
    .prepare(
      `select 1 from checkpoints c join checkpoints e on c.worktree_id=e.worktree_id
    where c.kind='git' and e.kind='git' and c.pruned_at is null and e.pruned_at is null
    and c.worktree_id=? and c.ref=? and c.tree_sha=? and e.end_tree_sha=? limit 1`,
    )
    .get(w.worktreeId, ref, from, input.endTreeSha);
  if (!pair) throw new KodaError('rewind.no_checkpoint');
  const delta = await changes(d, w, from, input.endTreeSha);
  const candidates = [...new Set(input.paths)]
    .filter((path) => {
      const change = delta.get(path);
      return change && (!change.created || !excluded(path));
    })
    .sort();
  if (!candidates.length) return [];
  await run(['read-tree', input.endTreeSha]);
  async function review() {
    const selected = await eligiblePaths(d, w, candidates);
    const conflicts: string[] = [];
    const observations = [];
    for (const path of selected) {
      const expected = delta.get(path);
      if (!expected) throw new KodaError('rewind.no_checkpoint');
      const current = await read(d, w, path, expected.oid, run);
      observations.push([path, current]);
      if (
        (current?.oid ?? null) !== expected.oid ||
        (current && d.workspace.platform !== 'win32' && current.mode !== expected.mode)
      )
        conflicts.push(path);
    }
    const digest = hash([w.worktreeId, ref, from, input.endTreeSha, observations]);
    const preview = conflicts
      .slice(0, 20)
      .map((p) => p.replaceAll('\n', '\\n').replaceAll('\r', '\\r'));
    while (preview.join('\n').length > 4096) preview.pop();
    return {
      selected,
      params: { digest, count: conflicts.length, shown: preview.length, paths: preview.join('\n') },
    };
  }
  const { params } = await review();
  if (requiresConfirmation(input, params.count, params.digest))
    throw new KodaError('rewind.conflict', { params });
  const { params: fresh, selected } = await review();
  if (
    fresh.digest !== params.digest ||
    (await eligiblePaths(d, w, selected)).length !== selected.length
  )
    throw new KodaError('rewind.conflict', { params: fresh });
  if (!selected.length) return [];
  await run(
    ['restore', '--worktree', '--source=' + from, '--pathspec-from-file=-', '--pathspec-file-nul'],
    paths(selected),
  );
  return selected;
}
