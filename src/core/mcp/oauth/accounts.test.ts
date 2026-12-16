import { it, expect, vi } from 'vitest';
import { f, caller, other, read, count } from '../../../../test/fixtures/mcp-oauth/harness';
import { createMcpAuthorization } from './index';
import type { IntegrationEntry } from '@koda/contracts/integration-catalogue';
function accountTarget(url: string, issuer: string) {
  const entry: IntegrationEntry = {
    id: 'fixture',
    name: 'Fixture',
    brand: 'fixture',
    category: 'mcp',
    kind: 'remote-mcp',
    description: 'fixture',
    multiAccount: true,
    delivery: 'm5',
    auth: [{ type: 'oauth-mcp', issuer }],
    identity: 'ask',
    scopes: [],
    toolPolicy: [],
    mcp: { url },
  };
  return { resource: url, entry, owner: { accountId: f.t.ids.next('acc') } };
}
function redirectFixture(issuer: string) {
  const net = f.deps.net;
  const send = net.send.bind(net);
  const local = f.as.origin;
  f.as.data.issuer = issuer;
  return vi.spyOn(net, 'send').mockImplementation(async (req, policy) => {
    if (policy.kind !== 'mcp-oauth') throw new Error('unexpected policy');
    await net.checkOAuth(req.url, policy, req.signal);
    const url = new URL(req.url);
    const mapped = new Request(local + url.pathname, {
      signal: req.signal,
      method: req.method,
      headers: req.headers,
      ...(req.body ? { body: await req.text() } : {}),
    });
    const result = await send(mapped, {
      kind: 'mcp-oauth',
      serverOrigin: local,
      allowedOrigins: [],
    });
    if (url.pathname === '/mcp')
      return new Response(null, {
        status: 401,
        headers: { 'WWW-Authenticate': 'Bearer resource_metadata="' + url.origin + '/prm"' },
      });
    if (url.pathname === '/prm')
      return Response.json({ resource: url.origin + '/mcp', authorization_servers: [issuer] });
    return result;
  });
}
async function adopt(id: string, accountId: string) {
  return f.auth.adopt(id, accountId, caller, (tx, grant) => {
    tx.conn
      .prepare(
        "insert into integration_accounts(id,integration_id,external_id,name,handle,auth_method,connected_at) values (?,'fixture',?,'n','h','oauth-mcp',0)",
      )
      .run(accountId, accountId);
    return grant;
  });
}
it('L15 AC 7: catalogue-bound CIMD uses the configured test document and adoption waits for identity', async () => {
  const issuer = 'https://auth.test';
  f.as.data.cimd = true;
  const target = accountTarget('https://tools.test/mcp', issuer);
  redirectFixture(issuer);
  const testCimdUrl = 'https://fixture.test/oauth/client.json';
  await f.auth.close();
  f.auth = createMcpAuthorization({ ...f.deps, testCimdUrl });
  const { flowId } = await f.auth.authorize(target, caller);
  expect(await read(flowId)).toMatchObject({ state: 'completed' });
  expect(new URL(f.browser.mock.calls[0]?.[0] ?? '').searchParams.get('client_id')).toBe(
    testCimdUrl,
  );
  expect(count()).toBe(0);
  expect(() => f.auth.pendingHeaders(flowId, target.resource, other)).toThrow();
  expect(f.auth.pendingHeaders(flowId, target.resource, caller).has('authorization')).toBe(true);
  const accountId = f.t.ids.next('acc');
  await adopt(flowId, accountId);
  expect(count()).toBe(1);
  expect((await f.auth.headers({ ...target, owner: { accountId } })).has('authorization')).toBe(
    true,
  );
  await expect(f.auth.headers(target)).rejects.toMatchObject({ code: 'mcp.auth_required' });
  await expect(adopt(flowId, accountId)).rejects.toMatchObject({
    code: 'mcp.oauth_flow_not_found',
  });
});
it('L15 AC 8 and L15 AC 13: account grants reuse only same-origin DCR and last release unregisters', async () => {
  const issuer = 'https://issuer.test';
  redirectFixture(issuer);
  const accounts = [];
  for (const host of ['a', 'a', 'b']) {
    const target = accountTarget('https://' + host + '.test/mcp', issuer);
    const { flowId } = await f.auth.authorize(target, caller);
    expect(await read(flowId)).toMatchObject({ state: 'completed' });
    await adopt(flowId, target.owner.accountId);
    accounts.push(target.owner);
  }
  expect(f.as.data.registers).toBe(2);
  for (const [i, owner] of accounts.entries()) {
    await f.auth.revoke(owner);
    expect(f.as.data.deletes).toBe(i);
  }
});
it.each(['https://as.test', 'https://10.0.0.5', 'https://as.test:8443', 'https://10.0.0.5:8443'])(
  'L03 AC 45 L15 AC 27 L15 AC 36 guard and confirm %s',
  async (issuer) => {
    const sent = redirectFixture(issuer);
    const confirm = f.deps.confirmOAuthOrigin;
    f.deps.confirmOAuthOrigin = async (id, hash, origin) => {
      const next = await confirm(id, hash, origin);
      f.t.db.write((tx) =>
        tx.conn
          .prepare('UPDATE mcp_servers SET config_hash=?,oauth_allowed_origins_json=? WHERE id=?')
          .run(next, JSON.stringify([origin]), id),
      );
      return next;
    };
    const { flowId } = await f.auth.authorize(f.target, caller);
    const events = await f.auth.authFlow({ flowId }, caller);
    const reasons = [];
    for await (const frame of events) {
      if (frame.type !== 'items') continue;
      for (const event of frame.items) {
        if (event.state !== 'confirming-issuer') continue;
        reasons.push(event.reason);
        expect(f.browser).not.toHaveBeenCalled();
        if (event.reason === 'private_origin') expect(sent).toHaveBeenCalledTimes(2);
        await f.auth.confirmAuthIssuer({ flowId }, caller);
      }
    }
    expect(reasons).toEqual(
      issuer === 'https://as.test' ? ['cross_domain'] : ['private_origin', 'cross_domain'],
    );
    expect(await read(flowId)).toMatchObject({ state: 'completed' });
    if (issuer === 'https://as.test') return;
    const persisted = f.t.db.conn
      .prepare('SELECT config_hash,oauth_allowed_origins_json FROM mcp_servers WHERE id=?')
      .get(f.serverId);
    expect(persisted).toEqual({
      config_hash: 'b'.repeat(64),
      oauth_allowed_origins_json: JSON.stringify([issuer]),
    });
    const secondId = f.t.ids.next('mcp');
    f.deps.oauthServer = async () => ({
      resource: f.as.resource,
      configHash: 'c'.repeat(64),
      allowedOrigins: [],
    });
    const otherServer = await f.auth.authorize(
      { resource: f.as.resource, owner: { serverId: secondId } },
      caller,
    );
    expect(await read(otherServer.flowId, 'confirming-issuer')).toMatchObject({
      reason: 'private_origin',
    });
    await f.auth.cancelAuth(otherServer, caller);
  },
);

it('L15 AC 7 native PKCE binds extra parameters and preserves PKCE and state', async () => {
  const issuer = 'https://issuer.test';
  redirectFixture(issuer);
  const target = accountTarget('https://tools.test/mcp', issuer);
  const method = {
    type: 'oauth-pkce' as const,
    clientId: 'fixture-app',
    issuer,
    authorizeUrl: issuer + '/authorize',
    tokenUrl: issuer + '/token',
    extraParams: { access_type: 'offline', state: 'substituted' },
  };
  target.entry.native = { apiHosts: ['tools.test'], tools: [] };
  target.entry.auth = [method];
  const { flowId } = await f.auth.authorizeAccount(target, method, caller);
  expect(await read(flowId)).toMatchObject({ state: 'completed' });
  const params = new URL(f.browser.mock.calls[0]?.[0] ?? '').searchParams;
  expect(params.get('state')).not.toBe('substituted');
  expect(params.get('access_type')).toBe('offline');
  expect(params.get('client_id')).toBe(method.clientId);
  await f.auth.discard(flowId, caller);
  expect(count()).toBe(0);
});
it('L15 AC 13 an abandoned staged grant expires and unregisters', async () => {
  const issuer = 'https://issuer.test';
  redirectFixture(issuer);
  const target = accountTarget('https://tools.test/mcp', issuer);
  const { flowId } = await f.auth.authorize(target, caller);
  expect(await read(flowId)).toMatchObject({ state: 'completed' });
  f.t.clock.advance(600000);
  expect(() => f.auth.pendingHeaders(flowId, target.resource, caller)).toThrow();
  await vi.waitFor(() => expect(f.as.data.deletes).toBe(1));
  expect(f.as.data.revokes).toBe(2);
});
it('Device responses remain staged until the originating client adopts its account', async () => {
  const issuer = 'https://issuer.test';
  const target = accountTarget('https://tools.test/mcp', issuer);
  const method = {
    type: 'device' as const,
    clientId: 'fixture-app',
    issuer,
    deviceUrl: issuer + '/device',
    tokenUrl: issuer + '/token',
  };
  target.entry.native = { apiHosts: ['tools.test'], tools: [] };
  target.entry.auth = [method];
  const { flowId } = await f.auth.stageDevice(
    target,
    method,
    Response.json({ access_token: 'device-fixture', token_type: 'Bearer', expires_in: 3600 }),
    caller,
  );
  expect(await read(flowId)).toMatchObject({ state: 'completed' });
  expect(count()).toBe(0);
  expect(() => f.auth.pendingHeaders(flowId, target.resource, other)).toThrow();
  await adopt(flowId, target.owner.accountId);
  expect((await f.auth.headers(target)).has('authorization')).toBe(true);
});
