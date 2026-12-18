import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { checkoutFixture } from '../../../../test/fixtures/git';
import { desktopFixture } from './m4-fixture';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));

it.each(['sha1', 'sha256'] as const)(
  'L20 AC 1, L20 §5: compose the signed %s project through a local caller, then reopen it',
  async (format) => {
    const app = await desktop();
    const { root, git } = await checkoutFixture(app.home, format);
    const { code } = app.client;
    expect((await code.listHosts({})).map((h) => h.id)).toEqual(['hst_local']);
    expect((await code.listRepos({})).items).toEqual([]);
    const grant = await app.grant(root, 'directory');
    await expect(app.other.code.addProject({ path: grant })).rejects.toMatchObject({
      code: 'path.grant_invalid',
    });
    const { value: row } = await code.addProject({ path: grant });
    await expect(code.addProject({ path: grant })).rejects.toMatchObject({
      code: 'path.grant_invalid',
    });
    expect(row).toMatchObject({ objectFormat: format, trust: 'untrusted' });
    const repoId = row.id;
    const checkout = row.worktrees.find((w) => w.primary);
    if (!checkout) throw new Error('No primary worktree');
    const worktreeId = checkout.id;
    expect(await code.listTerminals({ worktreeId })).toEqual([]);
    const { agent } = await app.chat();
    const session = { kind: 'session' as const, agentIds: [agent.id], worktreeId };
    await expect(app.client.conversations.create(session)).rejects.toMatchObject({
      code: 'code.untrusted',
    });
    const { preview } = await code.getRepo({ repoId, preview: true });
    if (!preview) throw new Error('No project review');
    await code.trustProject({ repoId, reviewHash: preview.reviewHash });
    const { value: conversation } = await app.client.conversations.create(session);
    expect(conversation.worktreeId).toBe(worktreeId);
    const hash = await git('rev-parse', 'HEAD');
    await writeFile(join(root, 'a.md'), 'modified\n');
    const state = await code.sourceControl({ worktreeId });
    expect(state.recentCommits[0]?.sha).toBe(hash);
    expect(state.changes).toContainEqual(expect.objectContaining({ path: 'a.md', staged: false }));
    await app.restart();
    const reopened = await app.client.code.getRepo({ repoId });
    expect(reopened).toMatchObject({ trust: 'trusted', objectFormat: format });
    expect((await app.client.code.sourceControl({ worktreeId })).changes).toEqual(state.changes);
  },
);
