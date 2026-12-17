import { it, expect } from 'vitest';
import { caller, f } from '../../../../test/fixtures/mcp-oauth/harness';
import { createIntegrationCatalogue } from '../catalogue';
import { fixture as peer } from '../native/fixture';
import { fixture, run } from './fixture';
async function submit(id: string, values: Record<string, string>) {
  const api = f.deps.secrets.api;
  const {
    value: { requestId },
  } = await api.createForm(
    {
      purposeKey: 'integrations.connect',
      target: { kind: 'integration-connect', id },
      fields: Object.keys(values).map((name) => ({
        name,
        label: name,
        kind: 'secret',
        required: true,
        secretKind: 'api-key',
      })),
    },
    caller.principal,
  );
  await api.submitForm({ requestId, values }, caller.principal);
  return requestId;
}
const token = 'synthetic-token';
const secret = { clientId: 'fixture-app', clientSecret: 'synthetic-password' };
const shop = {
  shop: { id: 'gid://shopify/Shop/2', name: 'Example', myshopifyDomain: 'example.myshopify.com' },
  currentAppInstallation: { accessScopes: [{ handle: 'read_products' }] },
};
const grant = { access_token: 'temporary-grant', expires_in: 3600 };
const cases: [
  string,
  'token' | 'client-credentials' | 'authorize-token',
  Record<string, string>,
  unknown[],
][] = [
  ['shopify', 'token', { token }, [{ data: shop }]],
  ['shopify', 'client-credentials', secret, [grant, { data: shop }]],
  [
    'zoom',
    'client-credentials',
    { ...secret, accountId: 'fake-tenant' },
    [grant, { users: [{ id: 'user' }] }],
  ],
  [
    'bitbucket',
    'token',
    { token, email: 'a@example.invalid' },
    [{ uuid: 'bb', display_name: 'User' }],
  ],
  [
    'trello',
    'authorize-token',
    { token, apiKey: 'app-key' },
    [{ id: 'member', fullName: 'Trello', username: 'user' }],
  ],
];
it.each(cases)(
  'L16 AC 4, 27 persists %s %s through account storage and rejects shop drift',
  async (id, method, fields, replies) => {
    const { accounts, deps } = fixture();
    deps.catalogue = createIntegrationCatalogue({ delivery: 'm6' });
    const { native, requests } = peer([...replies, ...replies].map((v) => Response.json(v)));
    deps.native = native;
    const secretFormId = await submit(id, fields);
    const result = await run(accounts, {
      id,
      method,
      mode: { kind: 'new' },
      input: { secretFormId, ...(id === 'shopify' ? { account: 'example' } : {}) },
    });
    expect(result).toMatchObject({ state: 'completed' });
    if (result?.state !== 'completed') return;
    const ctx = await accounts.nativeContext(result.accountId);
    await native.test(ctx);
    expect(requests).toHaveLength(replies.length * 2);
    if (id === 'shopify') {
      expect(ctx.configuredOrigin).toEqual('https://example.myshopify.com');
      const changed = await run(accounts, {
        id,
        method,
        mode: { kind: 'reconnect', accountId: result.accountId },
        input: { secretFormId: await submit(id, fields), account: 'other' },
      });
      expect(changed).toMatchObject({
        state: 'failed',
        error: { code: 'integrations.account_mismatch' },
      });
      expect(requests).toHaveLength(replies.length * 2);
    }
  },
);
