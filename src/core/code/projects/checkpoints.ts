import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { idSchema } from '@koda/contracts/schemas/ids';
import { KodaError } from '../../kernel';
import type { WorkingCopy, GitCheckpoints, GitCheckpoint } from '../ports';
import type { ProjectsDeps } from './ports';
import { commands, checked, exclusive, paths } from './shared';
import { restore, changes } from './restore';

const maxFile = 10 * 1024 * 1024;
const day = 86400000;
export const checkpointRef =
  /^refs\/koda\/checkpoints\/ses_[0-9A-HJKMNP-TV-Z]{26}\/([0-9]+)-[0-9A-HJKMNP-TV-Z]{26}-(start|end)$/;

async function privateIndex<T>(d: ProjectsDeps, task: (index: string) => Promise<T>) {
  const parent = join(d.runTempRoot, 'checkpoints');
  await mkdir(parent, { recursive: true, mode: 0o700 });
  if ((await d.workspace.realpath(parent)) !== parent) throw new KodaError('code.path_denied');
  const dir = join(parent, d.ids.ulid());
  await mkdir(dir, { mode: 0o700 });
  try {
    return await task(join(dir, 'index'));
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}
async function snapshot(d: ProjectsDeps, w: WorkingCopy, signal: AbortSignal, index: string) {
  const run = commands(d, w.root, signal, index);
  const real = await commands(d, w.root, signal)(['rev-parse', '--git-path', 'index']);
  const file = resolve(w.root, real.text);
  const main = join(w.mainRoot, '.git');
  if (
    file !== join(main, 'index') &&
    !(
      file.startsWith(join(main, 'worktrees') + (d.workspace.platform === 'win32' ? '\\' : '/')) &&
      /[\\/]index$/.test(file)
    )
  )
    throw new KodaError('code.path_denied');
  if ((await d.workspace.realpath(file)) !== file) throw new KodaError('code.path_denied');
  if (await d.workspace.lstat(file))
    await writeFile(index, await d.workspace.readFile(file), { mode: 0o600, flag: 'wx', signal });
  const untracked = await run(['ls-files', '--others', '--exclude-standard', '-z'], {
    maxBytes: 16 * 1024 * 1024,
  });
  const skipped: GitCheckpoint['skipped'] = [];
  const include: string[] = [];
  for (const path of untracked.data.split('\0').filter(Boolean)) {
    signal.throwIfAborted();
    const stat = await d.workspace.lstat(checked(d, w.root, path));
    if (!stat || stat.kind === 'dir') continue;
    if (stat.size > maxFile) skipped.push({ path, size: stat.size });
    else include.push(path);
  }
  await run(['add', '-u', '--']);
  if (include.length)
    await run(['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], paths(include));
  const treeSha = d.git.oid((await run(['write-tree'])).text, w.format);
  return { treeSha, skipped };
}
export async function prune(d: ProjectsDeps, w: WorkingCopy, signal: AbortSignal) {
  const run = commands(d, w.root, signal);
  const refs = await run([
    'for-each-ref',
    '--format=%(refname) %(objectname)',
    'refs/koda/checkpoints/',
  ]);
  const live = new Set(
    d.db.conn
      .prepare("select ref from checkpoints where kind='git' and pruned_at is null")
      .pluck()
      .all(),
  );
  const count = new Map<string, number>();
  for (const line of refs.text.split('\n').reverse()) {
    const [ref = '', oid = ''] = line.split(' ');
    const match = checkpointRef.exec(ref);
    if (!match) continue;
    const key = ref.split('/')[3] + ':' + match[2];
    const n = (count.get(key) ?? 0) + 1;
    count.set(key, n);
    if (live.has(ref) || (n <= 200 && Number(match[1]) >= d.clock.now() - 30 * day)) continue;
    await run(['update-ref', '-d', ref, d.git.oid(oid, w.format)]);
  }
}
export type RestoreInput = Parameters<GitCheckpoints['restoreCheckpoint']>[2] & {
  expectedConflictDigest?: string | undefined;
};
export function checkpoints(
  d: ProjectsDeps,
  resolveTree: (id: string) => WorkingCopy,
  lock = exclusive(),
) {
  return {
    async createCheckpoint(
      id: string,
      {
        sessionId,
        label,
        deadlineMs = 2000,
        signal,
      }: Parameters<GitCheckpoints['createCheckpoint']>[1],
    ) {
      idSchema('ses').parse(sessionId);
      const timer = new AbortController();
      const combined = signal ? AbortSignal.any([timer.signal, signal]) : timer.signal;
      const timeout = () => new KodaError('code.checkpoint_timeout');
      if (deadlineMs <= 0) throw timeout();
      const cancel = d.clock.setTimer(deadlineMs, () => timer.abort(timeout()));
      try {
        return await lock.run(id, () =>
          privateIndex(d, async (index) => {
            const w = resolveTree(id);
            const { treeSha, skipped } = await snapshot(d, w, combined, index);
            const run = commands(d, w.root, combined, index);
            const parent = await run(['rev-parse', '--verify', '--quiet', 'HEAD'], {
              acceptExit: [0, 1],
            });
            const commit = await run(
              [
                'commit-tree',
                treeSha,
                ...(parent.exitCode ? [] : ['-p', d.git.oid(parent.text, w.format)]),
                '-m',
                label,
              ],
              {
                identity: {
                  id: d.ids.next('gpr'),
                  provider: 'local',
                  label: 'Koda',
                  authorName: 'Koda',
                  authorEmail: 'checkpoint@koda.invalid',
                  isDefault: false,
                  accountState: 'local',
                  signing: { kind: 'none' },
                },
              },
            );
            const ref =
              'refs/koda/checkpoints/' +
              sessionId +
              '/' +
              d.clock.now() +
              '-' +
              d.ids.ulid() +
              '-' +
              label.slice(4);
            await run([
              'update-ref',
              ref,
              d.git.oid(commit.text, w.format),
              '0'.repeat(treeSha.length),
            ]);
            return { ref, treeSha, skipped };
          }),
        );
      } catch (e) {
        if (timer.signal.aborted) throw timeout();
        throw e;
      } finally {
        cancel();
      }
    },
    async changedPaths(id: string, from: string, to: string) {
      return [...(await changes(d, resolveTree(id), from, to)).keys()];
    },
    async restoreCheckpoint(id: string, ref: string, input: RestoreInput) {
      if (!checkpointRef.test(ref)) throw new KodaError('rewind.no_checkpoint');
      return lock.run(id, () =>
        privateIndex(d, (index) => restore(d, resolveTree(id), ref, input, index)),
      );
    },
  } satisfies GitCheckpoints;
}
