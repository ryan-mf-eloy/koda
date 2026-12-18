import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { toKodaError } from '@koda/contracts/errors';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { desktopFixture, POLL, turn } from './m4-fixture';
import { call, done } from './m4-proposal-fixture';
import { localCheckout } from './m6-checkout-fixture';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));
async function review(request: Promise<unknown>) {
  const error = await request.then(() => undefined, toKodaError);
  expect(error?.code).toBe('rewind.conflict');
  const { paths, digest } = error?.messageRef.params ?? {};
  expect(paths).toBe('a.md');
  if (typeof digest !== 'string') throw new Error('No review digest');
  return digest;
}
async function prepare(format: 'sha1' | 'sha256') {
  const t = await desktop();
  const { root, git, worktreeId } = await localCheckout(t, format, async ({ git, root }) => {
    await writeFile(join(root, 'a.md'), 'stash\n');
    await git('stash', 'push', '-m', 'retain');
    await writeFile(join(root, '.gitignore'), 'ignored.txt\n');
    await writeFile(join(root, 'a.md'), 'staged contents\n');
    await git('add', '--', 'a.md');
    await writeFile(join(root, 'a.md'), 'unstaged contents\n');
    await writeFile(join(root, 'ignored.txt'), 'ignored\n');
  });
  const { agent } = await t.chat('Developer', 'auto-edit');
  const {
    value: { id: conversationId },
  } = await t.client.conversations.create({ kind: 'session', agentIds: [agent.id], worktreeId });
  await t.client.conversations.update({ id: conversationId, permissionMode: 'auto-edit' });
  const index = join(root, '.git', 'index');
  const state = async () => ({
    head: await git('rev-parse', 'HEAD'),
    branch: await git('symbolic-ref', 'HEAD'),
    stash: await git('rev-parse', 'refs/stash'),
    index: await readFile(index),
  });
  return { t, root, worktreeId, conversationId, state };
}

it.each(['sha1', 'sha256'] as const)(
  'L06 AC 21, L06 AC 22: rewind %s file tools in the selected checkout after a restart',
  async (format) => {
    const { t, root, worktreeId, conversationId, state } = await prepare(format);
    const before = await state();
    const path = (name: string) => join(root, name);
    await t.load([
      turn([call('read_file', { path: 'a.md' })]),
      turn([
        call('write_file', { path: 'new.md', content: 'new' }),
        call('write_file', { path: 'a.md', content: 'changed' }),
      ]),
      done,
    ]);
    const {
      value: { messageId, runId },
    } = await t.client.sessions.send({
      conversationId,
      text: 'Update the two files',
      delivery: 'queue',
      uploadIds: [],
    });
    await t.waitForRun(runId);
    const checkpoint = () =>
      t.db
        .prepare('select kind,worktree_id,ref,end_ref,status from checkpoints where run_id=?')
        .get(runId);
    await expect.poll(checkpoint, POLL).toMatchObject({
      kind: 'git',
      worktree_id: worktreeId,
      status: 'ok',
      ref: expect.stringContaining('refs/'),
      end_ref: expect.stringContaining('refs/'),
    });
    expect(await readFile(path('a.md'), 'utf8')).toBe('changed');
    expect(await readFile(path('new.md'), 'utf8')).toBe('new');
    await t.restart();
    await writeFile(path('mine.md'), 'mine');
    await writeFile(path('ignored.txt'), 'still ignored');
    await writeFile(path('a.md'), 'my edit');
    const input = { conversationId, toMessageId: messageId, files: 'restore' as const };
    const rewind = (digest?: string) =>
      t.client.sessions.rewind({
        ...input,
        ...(digest ? { force: true, expectedConflictDigest: digest } : {}),
      });
    const old = await review(rewind());
    await writeFile(path('a.md'), 'another edit');
    const fresh = await review(rewind(old));
    expect(fresh).not.toBe(old);
    expect(await readFile(path('a.md'), 'utf8')).toBe('another edit');
    expect(await readFile(path('new.md'), 'utf8')).toBe('new');
    expect((await rewind(fresh)).value.restoredPaths.sort()).toEqual(['a.md', 'new.md']);
    expect(await readFile(path('a.md'), 'utf8')).toBe('unstaged contents\n');
    await expect(readFile(path('new.md'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(path('mine.md'), 'utf8')).toBe('mine');
    expect(await readFile(path('ignored.txt'), 'utf8')).toBe('still ignored');
    expect(await state()).toEqual(before);
  },
);
