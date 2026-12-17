import { readFile, writeFile, truncate } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import { fixture } from './fixture';
import { checkpoints } from './checkpoints';
describe.each(['sha1', 'sha256'] as const)('%s private index', (format) => {
  it('L20 AC 26 / L06 AC 21 / L06 AC 22: captures dirty work, reviews current bytes and restores only requested paths', async ({
    onTestFinished,
  }) => {
    const t = migratedTestDb();
    onTestFinished(() => t.close());
    const { deps, copy, root, git } = await fixture(t, format);
    const cp = checkpoints(deps, () => copy);
    const id = copy.worktreeId,
      sessionId = t.ids.next('ses');
    const a = join(root, 'a.md'),
      b = join(root, 'b.md'),
      large = join(root, 'large');
    await writeFile(a, 'staged');
    await git('add', '--', 'a.md');
    const index = join(root, '.git', 'index'),
      before = await readFile(index),
      head = await git('rev-parse', 'HEAD');
    await writeFile(a, 'start');
    await writeFile(large, '');
    await truncate(large, 20 * 1024 * 1024);
    const start = await cp.createCheckpoint(id, { sessionId, label: 'run-start' });
    expect(start.skipped).toEqual([{ path: 'large', size: 20 * 1024 * 1024 }]);
    await writeFile(a, 'end');
    await writeFile(b, 'new');
    const end = await cp.createCheckpoint(id, { sessionId, label: 'run-end' });
    const paths = await cp.changedPaths(id, start.treeSha, end.treeSha);
    expect(paths).toEqual(['a.md', 'b.md']);
    await writeFile(a, 'after');
    const other = join(root, 'other');
    await writeFile(other, 'user');
    const restore = (force: boolean, expectedConflictDigest?: string) =>
      cp.restoreCheckpoint(id, start.ref, {
        paths: [...paths, 'other'],
        force,
        endTreeSha: end.treeSha,
        ...(expectedConflictDigest ? { expectedConflictDigest } : {}),
      });
    const first = await restore(false).catch((e) => e);
    expect(first).toMatchObject({
      code: 'rewind.conflict',
      messageRef: { params: { paths: 'a.md', count: 1 } },
    });
    await writeFile(a, 'after again');
    const second = await restore(true, first.messageRef.params.digest).catch((e) => e);
    expect(second).toMatchObject({ code: 'rewind.conflict' });
    await restore(true, second.messageRef.params.digest);
    expect(await readFile(a, 'utf8')).toBe('start');
    await expect(readFile(b)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(other, 'utf8')).toBe('user');
    expect(await git('rev-parse', 'HEAD')).toBe(head);
    expect((await readFile(index)).equals(before)).toBe(true);
    await expect(
      cp.createCheckpoint(id, { sessionId, label: 'run-end', deadlineMs: 0 }),
    ).rejects.toMatchObject({ code: 'code.checkpoint_timeout' });
  });
});
