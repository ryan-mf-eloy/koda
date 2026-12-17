import { expect, it } from 'vitest';
import * as z from 'zod';
import { fixture, github } from './fixture';
import { createIntegrationCatalogue } from '../catalogue';
it.each([
  'gmail',
  'google-calendar',
  'google-drive',
  'youtube',
  'dropbox',
  'zoom',
  'microsoft',
  'trello',
  'shopify',
  'vercel',
  'intercom',
  'bitbucket',
])('L16 AC 27 validates %s definitions before opening transport', async (id) => {
  const { native, requests } = fixture([]);
  const definitions = native.definitions(id);
  expect(definitions.map(({ name }) => name)).toEqual(
    createIntegrationCatalogue()
      .get(id)
      .native?.tools.map((t) => t.name),
  );
  for (const { name, input } of definitions) {
    expect(z.toJSONSchema(input, { io: 'input' }).type).toBe('object');
    await expect(
      native.execute({ ...github, integrationId: id }, name, { bogus: true }),
    ).rejects.toMatchObject({ code: 'tool.invalid_input' });
  }
  expect(requests).toEqual([]);
});
const ctx = { ...github, integrationId: 'gitlab' };
it.each(['sha1', 'sha256'])('L16 AC 18/27 binds GitLab approval to %s', async (format) => {
  const sha = '1'.repeat(format === 'sha1' ? 40 : 64);
  const meta = { id: 4, repository_object_format: format };
  const { native, requests } = fixture([
    Response.json(meta),
    Response.json(meta),
    Response.json({ id: 1, username: 'actor' }),
    Response.json({ iid: 2, author: { id: 2 }, sha }),
    Response.json({ approved: true }),
  ]);
  const args = { project: 4, iid: 2, action: 'approve' };

  await expect(
    native.execute(ctx, 'review_merge_request', { ...args, sha: '2'.repeat(104 - sha.length) }),
  ).rejects.toMatchObject({ code: 'forge.object_format_mismatch' });
  await native.execute(ctx, 'review_merge_request', { ...args, sha });
  expect(requests.map((r) => r.method)).toEqual(['GET', 'GET', 'GET', 'GET', 'POST']);
  expect(await requests[4]?.json()).toEqual({ sha });
});
it('L16 AC 27 rejects cross-account delivery and stale GitLab format metadata', async () => {
  const { native, requests } = fixture([
    Response.json({ id: 5, repository_object_format: 'sha256' }),
  ]);
  await expect(
    native.execute(ctx, 'review_merge_request', {
      project: 4,
      iid: 3,
      sha: 'f'.repeat(64),
      action: 'approve',
    }),
  ).rejects.toBeDefined();
  expect(requests.map((r) => r.method)).toEqual(['GET']);
});
it('L16 AC 18 exposes a validated GitLab push only with a dispatcher', async () => {
  const args = { project: 4, branch: 'topic', sha: 'a'.repeat(64), repoId: 'repo_demo' };
  const { native } = fixture([Response.json({ id: 4, repository_object_format: 'sha256' })], {
    pushBranch: async (input) => {
      expect(input).toMatchObject({
        ...args,
        origin: 'https://gitlab.com',
        accountId: ctx.accountId,
      });
    },
  });
  expect((await native.execute(ctx, 'push_branch', args)).data).toEqual({ sha: args.sha });
});
