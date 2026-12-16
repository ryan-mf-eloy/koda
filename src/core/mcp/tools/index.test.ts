import { Client } from '@modelcontextprotocol/client';
import { expect, it, vi } from 'vitest';
import { createInbox } from '../../inbox';
import { createEventStore } from '../../db';
import { t, files } from '../../../../test/fixtures/mcp-content';
import { createMcpTools } from './index';
it('L15 §4.1 uses the live preview exactly once and denies replacement of an enabled lease', async () => {
  const id = t.ids.next('mcp');
  const config = 'a'.repeat(64);
  t.db.conn
    .prepare(
      "INSERT INTO mcp_servers(id,name,transport,url,config_hash,consented_hash,created_at,updated_at) VALUES(?,'demo','http','https://mcp.test',?,?,0,0)",
    )
    .run(id, config, config);
  const tool = { name: 'find' };
  const client = new Client({ name: 'fixture', version: '1' });
  vi.spyOn(client, 'getServerCapabilities').mockReturnValue({ tools: {} });
  vi.spyOn(client, 'listTools').mockResolvedValue({
    tools: [{ ...tool, inputSchema: { type: 'object' } }],
  });
  const policy = {
    serverId: id,
    configHash: config,
    name: 'demo',
    concurrency: 1,
    callTimeoutMs: 5000,
    scope: { kind: 'workspace' as const },
  };
  const peer = { client, close: vi.fn(), protocolVersion: 'test' };
  const release = vi.fn();
  const acquire = vi.fn(async () => ({ policy, peer, release }));
  const launcher = {
    acquire,
    invalidate: vi.fn(),
    getServer: vi.fn().mockResolvedValue({ id, enabled: true, config: { name: 'demo' } }),
  };
  const invalidateFrames = vi.fn();
  const tools = createMcpTools({
    ...t,
    events: createEventStore(t),
    inbox: createInbox({ ...t, bus: { emit: vi.fn() } }),
    signing: {
      unlocked: () => true,
      async write(changes, fn) {
        return t.db.write((tx) => fn(tx, changes));
      },
      apply: vi.fn(),
      signStored: () => 'signed',
      async remove(_keys, _by, fn) {
        return t.db.write(fn);
      },
    },
    policy: () => null,
    launcher: () => launcher,
    includeTool: () => true,
    appToolCall: vi.fn(),
    respondElicitation: vi.fn(),
    elicit: vi.fn(),
    authorize: vi.fn(),
    invalidateFrames,
    uploads: files.api,
    version: 'test',
    transport: { send: vi.fn() },
    headers: vi.fn(),
    refresh: vi.fn(),
    check: vi.fn(),
    checkAccount: vi.fn(),
    withActivity: async (_info, run) => run(),
    redactor: { containsSecret: () => false, redactValue: (v) => v },
  });
  const caller = { principal: 'local-desktop' as const, clientId: 'desktop' };
  const { service } = tools;
  try {
    const { value } = await service.previewTools({ id }, caller);
    expect(value.tools).toHaveLength(1);
    const input = { id, enabled: true, toolsHash: value.toolsHash };
    await expect(service.setEnabled(input, { ...caller, clientId: 'other' })).rejects.toThrow();
    expect(release).not.toHaveBeenCalled();
    expect((await service.setEnabled(input, caller)).value).toEqual({ id, enabled: true });
    expect(release).toHaveBeenCalledOnce();
    await expect(service.previewTools({ id }, caller)).rejects.toMatchObject({
      code: 'mcp.hash_stale',
    });
    expect(acquire).toHaveBeenCalledOnce();
    tools.onInvalidate(id);
    expect(invalidateFrames).toHaveBeenCalledWith(id);
  } finally {
    tools.close();
  }
});
