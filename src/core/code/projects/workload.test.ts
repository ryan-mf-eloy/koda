import { truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, describe } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import { realClock } from '../../kernel';
import { fixture } from './fixture';
import { checkpoints } from './checkpoints';
describe.each(['sha1', 'sha256'] as const)('%s W-repo', (format) => {
  it.runIf(process.env['KODA_PROJECT_BENCH'] === 'local')(
    'L20 AC 26 / L27 AC 12: 100k tracked files and three 20 MiB exclusions',
    { timeout: 180000 },
    async ({ onTestFinished, annotate }) => {
      const t = migratedTestDb();
      onTestFinished(() => t.close());
      const { deps, copy, root, git } = await fixture(t, format);
      const sample = Buffer.alloc(10240, 97);
      await writeFile(join(root, 'a.md'), sample);
      const oid = await git('hash-object', '-w', 'a.md');
      const name = (i: number) => 'd' + Math.floor(i / 1000) + '/f' + i;
      const lines = Array.from(
        { length: 99999 },
        (_, i) => '100644 ' + oid + '\t' + name(i) + '\0',
      ).join('');
      await deps.git.run({
        cwd: root,
        argv: ['update-index', '-z', '--index-info'],
        stdin: Buffer.from(lines),
        signal: new AbortController().signal,
      });
      await deps.git.run({
        cwd: root,
        argv: ['checkout-index', '--index', '-z', '--stdin'],
        stdin: Buffer.from(Array.from({ length: 99999 }, (_, i) => name(i) + '\0').join('')),
        signal: new AbortController().signal,
      });
      await git('add', 'a.md');
      await git('commit', '-m', 'fixture');
      for (let i = 0; i < 2200; i += 50) {
        await Promise.all(
          Array.from({ length: 50 }, (_, j) =>
            writeFile(join(root, i + j < 2000 ? name(i + j) : 'extra' + (i + j)), 'edited'),
          ),
        );
      }
      for (const path of ['x', 'y', 'z']) {
        await writeFile(join(root, path), '');
        await truncate(join(root, path), 20971520);
      }
      await git('status', '--short');
      const cp = checkpoints({ ...deps, clock: realClock }, () => copy);
      const started = realClock.now();
      const result = await cp.createCheckpoint(copy.worktreeId, {
        sessionId: t.ids.next('ses'),
        label: 'run-start',
        deadlineMs: 30000,
      });
      await annotate(JSON.stringify({ format, milliseconds: realClock.now() - started }));
      expect(result.skipped.map((v) => v.path)).toEqual(['x', 'y', 'z']);
      expect(await git('ls-tree', result.treeSha, '--', 'x', 'y', 'z')).toBe('');
    },
  );
});
