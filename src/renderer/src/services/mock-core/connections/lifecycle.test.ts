import { it, expect, vi, afterEach } from 'vitest';
import { createMockCore } from '..';
import { installCrypto } from '../context/test-files';
installCrypto();
afterEach(() => vi.useRealTimers());

it('L15 AC 22 and L15 AC 27 expire a preview and an issuer review without a successful callback', async () => {
  vi.useFakeTimers();
  const core = createMockCore({ params: new URLSearchParams('seed=empty') });
  try {
    const { mcp } = core.client;
    const draft = {
      name: 'offline',
      scope: { kind: 'workspace' },
      transport: 'http',
      url: 'https://fixture.invalid/mcp',
    } as const;
    const {
      value: { id, configHash },
    } = await mcp.createServer(draft);
    await mcp.consent({ id, configHash });
    const {
      value: { toolsHash },
    } = await mcp.previewTools({ id });
    const { value: oauth } = await mcp.createServer({
      ...draft,
      name: 'secure',
      authKind: 'oauth',
    });
    await mcp.consent({ id: oauth.id, configHash: oauth.configHash });
    const { value: flow } = await mcp.startAuth({ serverId: oauth.id });
    await expect(mcp.provideAuthClient({ ...flow, clientId: 'public' })).rejects.toMatchObject({
      code: 'mcp.oauth_state_mismatch',
    });
    await expect(core.connect().mcp.confirmAuthIssuer(flow)).rejects.toMatchObject({
      code: 'mcp.oauth_flow_not_found',
    });
    const stream = await mcp.authFlow(flow);
    const reader = stream[Symbol.asyncIterator]();
    expect((await reader.next()).value).toMatchObject({ type: 'items', cursor: 2 });
    vi.advanceTimersByTime(600000);
    await expect(mcp.setEnabled({ id, enabled: true, toolsHash })).rejects.toMatchObject({
      code: 'mcp.hash_stale',
    });
    expect((await reader.next()).value).toMatchObject({
      type: 'items',
      items: [{ state: 'timed-out' }],
      cursor: 3,
    });
    expect((await reader.next()).value).toMatchObject({ type: 'end', reason: 'completed' });
    await reader.return?.();
    expect(core.feed.activeStreams).toBe(0);
  } finally {
    core.dispose();
  }
});

it('L15 AC 19 binds import decisions to the latest scan and consumes them once', async () => {
  const core = createMockCore({ params: new URLSearchParams('seed=empty&live=off') });
  try {
    const { mcp } = core.client;
    const [first] = await mcp.scanImports({});
    const [second] = await mcp.scanImports({});
    if (!first || !second) throw new Error('Missing candidates');
    const apply = (id: string) =>
      mcp.applyImport({ candidates: [{ id, include: true, importSecrets: false }] });
    await expect(apply(first.id)).rejects.toMatchObject({ code: 'mcp.import_parse_failed' });
    const [current] = await mcp.scanImports({});
    if (!current) throw new Error('Missing candidate');
    expect((await apply(current.id)).value[0]?.enabled).toBe(false);
    await expect(apply(current.id)).rejects.toMatchObject({ code: 'mcp.import_parse_failed' });
  } finally {
    core.dispose();
  }
});
