import { describe, expect, it } from 'vitest';
import { IntegrationCatalogueSchema, IntegrationEntrySchema } from './integration-catalogue';

const base = {
  id: 'service',
  name: 'Service',
  brand: 'brand',
  category: 'code',
  kind: 'remote-mcp',
  description: 'Fixture',
  mcp: { url: 'https://service.example.test/mcp' },
  auth: [{ type: 'oauth-mcp' }],
  identity: 'ask',
  scopes: [],
  multiAccount: true,
  delivery: 'm5',
};
describe('bundled integration authorities', () => {
  it('validates one stable key per entry and refuses arbitrary configuration fields', () => {
    const doc = { version: 1, entries: [base] };
    expect(IntegrationCatalogueSchema.safeParse(doc).success).toBe(true);
    expect(IntegrationCatalogueSchema.safeParse({ ...doc, entries: [base, base] }).success).toBe(
      false,
    );
    expect(IntegrationEntrySchema.safeParse({ ...base, credentials: [] }).success).toBe(false);
    expect(
      IntegrationEntrySchema.safeParse({
        ...base,
        auth: [{ type: 'token', header: 'Authorization', prefix: 'Bearer ', value: 'unexpected' }],
      }).success,
    ).toBe(false);
  });
  it('separates loopback, native, link and public MCP targets', () => {
    const mcp = { url: 'http://127.0.0.1:3845/mcp' };
    expect(IntegrationEntrySchema.safeParse({ ...base, mcp }).success).toBe(false);
    const local = { ...base, mcp, kind: 'local-mcp', multiAccount: false };
    expect(IntegrationEntrySchema.safeParse(local).success).toBe(true);
    expect(
      IntegrationEntrySchema.safeParse({
        ...local,
        mcp: { url: 'http://localhost.other.test/mcp' },
      }).success,
    ).toBe(false);
    expect(IntegrationEntrySchema.safeParse({ ...base, kind: 'native' }).success).toBe(false);
    expect(
      IntegrationEntrySchema.safeParse({
        ...base,
        kind: 'link',
        link: { target: 'automations.webhookTrigger' },
      }).success,
    ).toBe(false);
  });
  it('refuses missing tool scopes, duplicate grants and unknown risk labels', () => {
    const scope = {
      id: 'files',
      label: 'Files',
      description: 'Files',
      access: 'read',
      defaultEnabled: true,
      tools: ['list'],
    };
    const tool = { name: 'list', scope: 'files', classes: ['read'] };
    const native = { apiHosts: ['api.example.test'], tools: [tool] };
    const entry = { ...base, kind: 'native', mcp: undefined, connector: 'google', native };
    expect(IntegrationEntrySchema.safeParse(entry).success).toBe(false);
    expect(IntegrationEntrySchema.safeParse({ ...entry, scopes: [scope, scope] }).success).toBe(
      false,
    );
    expect(IntegrationEntrySchema.safeParse({ ...entry, scopes: [scope] }).success).toBe(true);
    expect(
      IntegrationEntrySchema.safeParse({
        ...entry,
        scopes: [scope],
        native: { ...native, tools: [{ ...tool, classes: ['low'] }] },
      }).success,
    ).toBe(false);
  });
});
