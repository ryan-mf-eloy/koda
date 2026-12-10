import { draftEndpoint, emptyDraft, isDraftComplete, simulateMcpTest } from './mcp';

describe('MCP draft helpers', () => {
  it('requires a valid name and a command or URL', () => {
    const draft = { ...emptyDraft(), name: 'acme-db' };
    expect(isDraftComplete(draft)).toBe(false);
    expect(isDraftComplete({ ...draft, command: 'npx' })).toBe(true);
    expect(isDraftComplete({ ...draft, name: 'Acme DB', command: 'npx' })).toBe(false);
    expect(isDraftComplete({ ...draft, transport: 'http', url: 'mcp.acme.dev' })).toBe(false);
    expect(isDraftComplete({ ...draft, transport: 'http', url: 'https://mcp.acme.dev' })).toBe(
      true,
    );
  });

  it('builds the endpoint shown in the table', () => {
    expect(draftEndpoint({ ...emptyDraft(), command: 'npx', args: '-y @acme/mcp' })).toBe(
      'npx -y @acme/mcp',
    );
    expect(draftEndpoint({ ...emptyDraft(), transport: 'http', url: ' https://x.dev ' })).toBe(
      'https://x.dev',
    );
  });

  it('discovers tools that fit the server, or fails', () => {
    const ok = simulateMcpTest({
      ...emptyDraft(),
      name: 'acme-db',
      command: 'npx',
      args: 'postgres-mcp',
    });
    expect(ok.ok && ok.tools.map((tool) => tool.name)).toContain('query');
    expect(simulateMcpTest({ ...emptyDraft(), name: 'x', command: 'broken-server' }).ok).toBe(
      false,
    );
  });
});
