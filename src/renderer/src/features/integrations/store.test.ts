import type { Agent, Integration } from '@/domain';
import { useIntegrations } from './store';

const agent = (id: string, tools: Agent['tools'] = []): Agent => ({ id, name: id, tools }) as Agent;

const integration = (
  id: string,
  status: Integration['status'],
  agentIds: string[] = [],
): Integration => ({
  id,
  name: id,
  brand: id,
  category: 'code',
  description: '',
  status,
  scopes: [{ id: 'read', label: 'Read', description: '', granted: true }],
  agentIds,
});

function seed() {
  useIntegrations.getState().hydrate({
    integrations: [integration('github', 'connected', ['nova']), integration('figma', 'available')],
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

  it('connects an available integration', () => {
    useIntegrations.getState().connect('figma', 'acme · maya@acme.dev');
    expect(get('figma')).toMatchObject({ status: 'connected', account: 'acme · maya@acme.dev' });
    expect(get('figma').connectedAt).toBeDefined();
  });

  it('disconnect clears the account and every agent’s access', () => {
    useIntegrations.getState().disconnect('github');
    expect(get('github')).toMatchObject({ status: 'available', account: undefined, agentIds: [] });
    expect(useIntegrations.getState().access.github!.nova!.access).toBe('off');
  });

  it('granting agents after connecting updates the agent list', () => {
    useIntegrations.getState().connect('figma');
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
