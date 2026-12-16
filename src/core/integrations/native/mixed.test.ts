import { it, expect } from 'vitest';
import { fixture, github } from './fixture';
it.each(['eu', 'au'])(
  'L16 AC 27: Intercom %s stays in-region for profile, search and replies',
  async (region) => {
    const ctx = { ...github, integrationId: 'intercom', region, methodIndex: 2 };
    const { native, requests, policies } = fixture([
      Response.json({ id: '1', name: 'A', email: 'a@b.example' }),
      Response.json({ conversations: [{ id: '3', state: 'open', extra: github.token }] }),
      Response.json({ id: '1', name: 'A' }),
      Response.json({ id: '3', conversation_parts: { conversation_parts: [{ id: '4' }] } }),
    ]);
    expect((await native.identity(ctx)).externalId).toBe('1');
    expect(await native.execute(ctx, 'search_conversations', { updatedAfter: 123 })).toEqual({
      data: [{ id: '3', state: 'open' }],
    });
    const result = await native.execute(ctx, 'reply', {
      conversation: '3',
      body: 'Hello',
    });
    expect(result.data).toEqual({ id: '3' });
    const root = 'https://api.' + region + '.intercom.io';
    expect(requests.map((r) => [r.method, r.url])).toEqual([
      ['GET', root + '/me'],
      ['POST', root + '/conversations/search'],
      ['GET', root + '/me'],
      ['POST', root + '/conversations/3/reply'],
    ]);
    for (const p of policies) expect(p).toEqual({ kind: 'integration', origins: [root] });
    expect(await requests[3]?.json()).toEqual({
      message_type: 'comment',
      type: 'admin',
      admin_id: '1',
      body: 'Hello',
    });
    expect(native.definitions('intercom').find((t) => t.name === 'reply')?.classes).toEqual([
      'write',
      'send',
    ]);
    await expect(native.identity({ ...ctx, region: 'us' })).rejects.toMatchObject({
      code: 'integrations.host_not_allowed',
    });
  },
);
it('L16 AC 27: Vercel token fallback projects deployments without environment values', async () => {
  const ctx = { ...github, integrationId: 'vercel' };
  const { native, requests } = fixture([
    Response.json({ user: { id: 'a', username: 'me' } }),
    Response.json({ deployments: [{ uid: 'd', name: 'app', state: 'READY', env: github.token }] }),
    Response.json({ id: 'next' }),
  ]);
  expect((await native.identity(ctx)).externalId).toBe('a');
  expect(await native.execute(ctx, 'list_deployments', { teamId: 'team_a' })).toEqual({
    data: [{ uid: 'd', name: 'app', state: 'READY' }],
  });
  expect(
    (await native.execute(ctx, 'redeploy', { teamId: 'team_a', deploymentId: 'd', name: 'app' }))
      .vendorItemId,
  ).toBe('next');
  expect(requests.map((r) => [r.method, r.url])).toEqual([
    ['GET', 'https://api.vercel.com/v2/user'],
    ['GET', 'https://api.vercel.com/v7/deployments?teamId=team_a'],
    ['POST', 'https://api.vercel.com/v13/deployments?teamId=team_a'],
  ]);
  expect(await requests[2]?.json()).toEqual({ deploymentId: 'd', name: 'app' });
});
it('L16 AC 27: Bitbucket reads and creates pull requests on a fixed repository path', async () => {
  const ctx = { ...github, integrationId: 'bitbucket' };
  const repo = { workspace: 'owner', repo: 'repo' };
  const pr = { id: 9, title: 'Example', state: 'OPEN' };
  const { native, requests } = fixture([
    Response.json({ values: [{ ...pr, extra: github.token }] }),
    Response.json(pr),
  ]);
  expect(await native.execute(ctx, 'list_pull_requests', repo)).toEqual({ data: [pr] });
  expect(
    (
      await native.execute(ctx, 'create_pull_request', {
        ...repo,
        title: 'Example',
        source: 'topic',
        destination: 'main',
      })
    ).vendorItemId,
  ).toBe('9');
  for (const r of requests)
    expect(r.url).toBe('https://api.bitbucket.org/2.0/repositories/owner/repo/pullrequests');
  expect(requests[1]?.method).toBe('POST');
  expect(await requests[1]?.json()).toEqual({
    title: 'Example',
    source: { branch: { name: 'topic' } },
    destination: { branch: { name: 'main' } },
  });
});
