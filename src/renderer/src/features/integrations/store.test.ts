import type { Agent, Integration, IntegrationAccount } from '@/domain';
import { useIntegrations } from './store';

const agent = (id: string, tools: Agent['tools'] = []): Agent => ({ id, name: id, tools }) as Agent;

const account = (id: string, extra: Partial<IntegrationAccount> = {}): IntegrationAccount => ({
  id,
  name: id,
  handle: `${id}@acme.dev`,
  status: 'connected',
  connectedAt: '2026-11-01T00:00:00.000Z',
  agentIds: [],
  isDefault: false,
  ...extra,
});

const integration = (id: string, accounts: IntegrationAccount[] = []): Integration => ({
  id,
  name: id,
  brand: id,
  category: 'code',
  description: '',
  accounts,
  status: accounts.length ? 'connected' : 'available',
  scopes: [{ id: 'read', label: 'Read', description: '', granted: true }],
  agentIds: [...new Set(accounts.flatMap((item) => item.agentIds))],
});

function seed() {
  useIntegrations.getState().hydrate({
    integrations: [
      integration('github', [
        account('acme', { isDefault: true, agentIds: ['nova'] }),
        account('home', { status: 'expired' }),
      ]),
      integration('figma'),
    ],
    mcpServers: [
      {
        id: 'fs',
        name: 'fs',
        transport: 'stdio',
        endpoint: 'npx fs',
        status: 'running',
        toolCount: 3,
      },
      {
        id: 'bad',
        name: 'bad',
        transport: 'http',
        endpoint: 'https://x',
        status: 'error',
        toolCount: 0,
        error: '401',
      },
    ],
    agents: [
      agent('nova', [{ integrationId: 'github', access: 'write', requiresApproval: false }]),
      agent('rune'),
    ],
  });
}

const get = (id: string) => useIntegrations.getState().integrations.find((item) => item.id === id)!;

describe('integrations store', () => {
  beforeEach(seed);

  it('seeds per-agent access from the agents’ grants', () => {
    const access = useIntegrations.getState().access.github!;
    expect(access.nova).toEqual({ access: 'write', askFirst: false });
    expect(access.rune).toEqual({ access: 'off', askFirst: true });
  });

  it('summarizes accounts on hydrate', () => {
    expect(get('github')).toMatchObject({
      status: 'needs-attention',
      account: 'acme · acme@acme.dev',
    });
  });

  it('connects an available integration with a first, default account', () => {
    const { openConnect, connect } = useIntegrations.getState();
    openConnect('figma');
    expect(useIntegrations.getState().connectMode).toEqual({ kind: 'new' });
    const added = connect('figma');
    expect(get('figma').status).toBe('connected');
    expect(get('figma').accounts).toEqual([
      expect.objectContaining({ id: added!.id, isDefault: true }),
    ]);
  });

  it('opens a broken integration in reconnect mode and signs the account in again', () => {
    const { openConnect, connect } = useIntegrations.getState();
    openConnect('github');
    expect(useIntegrations.getState().connectMode).toEqual({
      kind: 'reconnect',
      accountId: 'home',
    });
    expect(connect('github')?.status).toBe('connected');
    expect(get('github').status).toBe('connected');
  });

  it('adds another account without changing the default', () => {
    const { connect } = useIntegrations.getState();
    const added = connect('github', { kind: 'add' })!;
    expect(get('github').accounts).toHaveLength(3);
    expect(get('github').accounts.find((item) => item.isDefault)?.id).toBe('acme');
    useIntegrations.getState().grantAgents('github', ['rune'], added.id);
    expect(get('github').agentIds.sort()).toEqual(['nova', 'rune']);
    expect(useIntegrations.getState().access.github!.rune!.access).toBe('read');
  });

  it('sets the default and disconnects one account at a time', () => {
    const { setDefaultAccount, disconnectAccount } = useIntegrations.getState();
    setDefaultAccount('github', 'home');
    expect(get('github').accounts[0]!.id).toBe('home');
    disconnectAccount('github', 'home');
    expect(get('github').accounts.map((item) => item.id)).toEqual(['acme']);
    expect(get('github').accounts[0]!.isDefault).toBe(true);
    expect(get('github').status).toBe('connected');
  });

  it('disconnect removes every account and every agent’s access', () => {
    useIntegrations.getState().disconnect('github');
    expect(get('github')).toMatchObject({ status: 'available', account: undefined, agentIds: [] });
    expect(useIntegrations.getState().access.github!.nova!.access).toBe('off');
  });

  it('granting agents after connecting updates the agent list', () => {
    useIntegrations.getState().connect('figma', { kind: 'new' });
    useIntegrations.getState().grantAgents('figma', ['rune']);
    expect(get('figma').agentIds).toEqual(['rune']);
    expect(useIntegrations.getState().access.figma!.rune).toEqual({
      access: 'read',
      askFirst: true,
    });
  });

  it('changing access keeps agentIds in sync', () => {
    useIntegrations.getState().setAgentAccess('github', 'rune', 'read');
    expect(get('github').agentIds.sort()).toEqual(['nova', 'rune']);
    useIntegrations.getState().setAgentAccess('github', 'nova', 'off');
    expect(get('github').agentIds).toEqual(['rune']);
  });

  it('toggles scopes', () => {
    useIntegrations.getState().toggleScope('github', 'read');
    expect(get('github').scopes[0]!.granted).toBe(false);
  });

  it('toggles MCP servers and keeps a failing one in error', () => {
    const { toggleMcp } = useIntegrations.getState();
    toggleMcp('fs');
    toggleMcp('bad');
    expect(useIntegrations.getState().mcpServers.map((s) => s.status)).toEqual([
      'stopped',
      'stopped',
    ]);
    toggleMcp('bad');
    expect(useIntegrations.getState().mcpServers[1]!.status).toBe('error');
    useIntegrations.getState().restartMcp('bad');
    expect(useIntegrations.getState().mcpServers[1]).toMatchObject({
      status: 'running',
      error: undefined,
    });
  });
});
