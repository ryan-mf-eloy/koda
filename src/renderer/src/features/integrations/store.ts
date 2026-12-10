import { create } from 'zustand';
import type { Agent, ID, Integration, McpServer } from '@/domain';
import { services } from '@/services';

export type AgentAccessLevel = 'off' | 'read' | 'write';

export interface AgentAccess {
  access: AgentAccessLevel;
  askFirst: boolean;
}

/** integrationId → agentId → access. */
export type AccessMap = Record<ID, Record<ID, AgentAccess>>;

export interface IntegrationsData {
  integrations: Integration[];
  mcpServers: McpServer[];
  agents: Agent[];
}

interface IntegrationsState extends IntegrationsData {
  status: 'idle' | 'loading' | 'ready';
  access: AccessMap;
  /** Integration shown in the detail drawer. */
  drawerId: ID | null;
  /** Integration in the connect dialog. */
  connectId: ID | null;
  mcpDialogOpen: boolean;
  /** Name pre-filled in the MCP dialog (from a search with no results). */
  mcpPrefill: string;

  load: () => Promise<void>;
  hydrate: (data: IntegrationsData) => void;
  openDrawer: (id: ID | null) => void;
  openConnect: (id: ID | null) => void;
  setMcpDialogOpen: (open: boolean, prefill?: string) => void;

  connect: (id: ID, account?: string) => void;
  disconnect: (id: ID) => void;
  grantAgents: (id: ID, agentIds: ID[]) => void;
  toggleScope: (id: ID, scopeId: ID) => void;
  setAgentAccess: (id: ID, agentId: ID, access: AgentAccessLevel) => void;
  setAskFirst: (id: ID, agentId: ID, askFirst: boolean) => void;

  toggleMcp: (id: ID) => void;
  restartMcp: (id: ID) => void;
  addMcp: (server: McpServer) => void;
  removeMcp: (id: ID) => void;
}

/** Initial per-agent access from each integration's agent list and the agents' own grants. */
export function buildAccess(integrations: Integration[], agents: Agent[]): AccessMap {
  const map: AccessMap = {};
  for (const integration of integrations) {
    const row: Record<ID, AgentAccess> = {};
    for (const agent of agents) {
      const grant = agent.tools.find((tool) => tool.integrationId === integration.id);
      const using = integration.agentIds.includes(agent.id);
      row[agent.id] = using
        ? {
            access: grant && grant.access !== 'off' ? grant.access : 'read',
            askFirst: grant?.requiresApproval ?? true,
          }
        : { access: 'off', askFirst: true };
    }
    map[integration.id] = row;
  }
  return map;
}

const agentIdsWithAccess = (row: Record<ID, AgentAccess>): ID[] =>
  Object.entries(row)
    .filter(([, value]) => value.access !== 'off')
    .map(([agentId]) => agentId);

export const useIntegrations = create<IntegrationsState>((set, get) => {
  const patch = (id: ID, change: (integration: Integration) => Integration) =>
    set((state) => ({
      integrations: state.integrations.map((item) => (item.id === id ? change(item) : item)),
    }));

  const patchMcp = (id: ID, change: (server: McpServer) => McpServer) =>
    set((state) => ({
      mcpServers: state.mcpServers.map((item) => (item.id === id ? change(item) : item)),
    }));

  const setRow = (id: ID, update: (row: Record<ID, AgentAccess>) => Record<ID, AgentAccess>) => {
    const row = update({ ...(get().access[id] ?? {}) });
    set((state) => ({ access: { ...state.access, [id]: row } }));
    patch(id, (integration) => ({ ...integration, agentIds: agentIdsWithAccess(row) }));
  };

  return {
    integrations: [],
    mcpServers: [],
    agents: [],
    status: 'idle',
    access: {},
    drawerId: null,
    connectId: null,
    mcpDialogOpen: false,
    mcpPrefill: '',

    load: async () => {
      if (get().status !== 'idle') return;
      set({ status: 'loading' });
      const [integrations, mcpServers, agents] = await Promise.all([
        services.integrations.list(),
        services.integrations.mcpServers(),
        services.agents.list(),
      ]);
      get().hydrate({ integrations, mcpServers, agents });
    },

    hydrate: ({ integrations, mcpServers, agents }) =>
      set({
        integrations: integrations.map((item) => ({
          ...item,
          scopes: item.scopes.map((s) => ({ ...s })),
        })),
        mcpServers: [...mcpServers],
        agents,
        access: buildAccess(integrations, agents),
        status: 'ready',
      }),

    openDrawer: (drawerId) => set({ drawerId }),
    openConnect: (connectId) => set({ connectId }),
    setMcpDialogOpen: (mcpDialogOpen, mcpPrefill = '') => set({ mcpDialogOpen, mcpPrefill }),

    connect: (id, account) =>
      patch(id, (integration) => ({
        ...integration,
        status: 'connected',
        account: account ?? integration.account ?? 'acme · maya@acme.dev',
        connectedAt: new Date().toISOString(),
      })),

    disconnect: (id) => {
      setRow(id, (row) =>
        Object.fromEntries(
          Object.keys(row).map((agentId) => [agentId, { access: 'off', askFirst: true }]),
        ),
      );
      patch(id, (integration) => ({
        ...integration,
        status: 'available',
        account: undefined,
        connectedAt: undefined,
        agentIds: [],
      }));
    },

    grantAgents: (id, agentIds) =>
      setRow(id, (row) => {
        const ids = new Set([...Object.keys(row), ...agentIds]);
        return Object.fromEntries(
          [...ids].map((agentId) => [
            agentId,
            agentIds.includes(agentId)
              ? { access: row[agentId]?.access === 'write' ? 'write' : 'read', askFirst: true }
              : { access: 'off', askFirst: row[agentId]?.askFirst ?? true },
          ]),
        );
      }),

    toggleScope: (id, scopeId) =>
      patch(id, (integration) => ({
        ...integration,
        scopes: integration.scopes.map((scope) =>
          scope.id === scopeId ? { ...scope, granted: !scope.granted } : scope,
        ),
      })),

    setAgentAccess: (id, agentId, access) =>
      setRow(id, (row) => ({
        ...row,
        [agentId]: { askFirst: row[agentId]?.askFirst ?? true, access },
      })),

    setAskFirst: (id, agentId, askFirst) =>
      setRow(id, (row) => ({
        ...row,
        [agentId]: { access: row[agentId]?.access ?? 'off', askFirst },
      })),

    toggleMcp: (id) =>
      patchMcp(id, (server) => ({
        ...server,
        status: server.status === 'stopped' ? (server.error ? 'error' : 'running') : 'stopped',
      })),

    restartMcp: (id) =>
      patchMcp(id, (server) => ({
        ...server,
        status: 'running',
        error: undefined,
        toolCount: server.toolCount || server.tools?.length || 4,
      })),

    addMcp: (server) => set((state) => ({ mcpServers: [...state.mcpServers, server] })),
    removeMcp: (id) =>
      set((state) => ({ mcpServers: state.mcpServers.filter((server) => server.id !== id) })),
  };
});
