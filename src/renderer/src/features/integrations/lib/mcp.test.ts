import { draftFromConfig, emptyDraft, isDraftComplete, toDraft } from './mcp';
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
  it('L15 AC 1, 41: builds explicit package launches and preserves argv boundaries', () => {
    const draft = {
      ...emptyDraft(),
      kind: 'npm' as const,
      command: 'pkg',
      version: '1.0.1',
      args: [{ id: 1, text: 'a b', secret: false }],
    };
    expect(toDraft(draft, {})).toMatchObject({
      launch: { kind: 'npm', name: 'pkg', version: '1.0.1' },
      args: ['a b'],
    });
    expect(toDraft({ ...draft, kind: 'oci', digest: 'sha256:test' }, {}).launch).toMatchObject({
      digest: 'sha256:test',
    });
  });
  it('L15 AC 37: editing retains masked positions and never sends placeholders', () => {
    const draft = draftFromConfig({
      name: 'db',
      transport: 'stdio',
      scope: { kind: 'workspace' },
      launch: { kind: 'binary', command: 'db' },
      args: ['x', '•••'],
      secretArgs: [1],
      secretUrl: false,
      headers: [],
      env: [{ key: 'LOGIN', set: true }],
    });
    expect(toDraft(draft, {})).toMatchObject({
      args: ['x', { secret: true }],
      env: [{ key: 'LOGIN' }],
    });
    expect(JSON.stringify(toDraft(draft, {}))).not.toContain('•••');
  });
});
