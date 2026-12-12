import { create } from 'zustand';
import type { Agent, ID, Integration, IntegrationAccount, McpServer } from '@/domain';
import { isLegacyUnavailable, loadAgentViews, services } from '@/services';
import {
  addAccount,
  grantAgent,
  nextAccount,
  reconnectAccount,
  removeAccount,
  revokeAgent,
  setAccountAgents,
  setDefaultAccount,
  summarize,
} from './lib/accounts';

export type AgentAccessLevel = 'off' | 'read' | 'write';

export interface AgentAccess {
  access: AgentAccessLevel;
  askFirst: boolean;
}

/**
 * What the connect dialog does: connect for the first time, add another account, or sign an
 * expired account in again.
 */
export type ConnectMode = { kind: 'new' } | { kind: 'add' } | { kind: 'reconnect'; accountId: ID };

/** integrationId → agentId → access. */
export type AccessMap = Record<ID, Record<ID, AgentAccess>>;

export interface IntegrationsData {
  integrations: Integration[];
  mcpServers: McpServer[];
  agents: Agent[];
}

interface IntegrationsState extends IntegrationsData {
  /** `unavailable`: the Core does not serve integrations yet ("Coming soon"). */
  status: 'idle' | 'loading' | 'ready' | 'unavailable' | 'error';
  access: AccessMap;
  /** Integration shown in the detail drawer. */
  drawerId: ID | null;
  /** Account highlighted and focused in the drawer (a deep link from Settings → Git). */
  focusAccountId: ID | null;
  /** Integration in the connect dialog. */
  connectId: ID | null;
  connectMode: ConnectMode;
  mcpDialogOpen: boolean;
  /** MCP server whose log is open. */
  logId: ID | null;
  /** Name pre-filled in the MCP dialog (from a search with no results). */
  mcpPrefill: string;

  load: () => Promise<void>;
  hydrate: (data: IntegrationsData) => void;
  /** Opens (or closes, with null) the detail drawer, optionally focusing one of its accounts. */
  openDrawer: (id: ID | null, accountId?: ID) => void;
  /** Opens the connect dialog; the mode defaults from the integration's accounts. */
  openConnect: (id: ID | null, mode?: ConnectMode) => void;
  setMcpDialogOpen: (open: boolean, prefill?: string) => void;
  openLog: (id: ID | null) => void;

  /** Finishes the connect dialog for `mode`; returns the account that was added or signed in. */
  connect: (id: ID, mode?: ConnectMode) => IntegrationAccount | undefined;
  /** Removes every account. */
  disconnect: (id: ID) => void;
  disconnectAccount: (id: ID, accountId: ID) => void;
  setDefaultAccount: (id: ID, accountId: ID) => void;
  /** Which agents may use one account (defaults to the default account). */
  grantAgents: (id: ID, agentIds: ID[], accountId?: ID) => void;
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

/** Agents now using the integration get at least Read; agents no longer using it go Off. */
export function syncAccess(row: Record<ID, AgentAccess>, agentIds: ID[]): Record<ID, AgentAccess> {
  const ids = new Set([...Object.keys(row), ...agentIds]);
  return Object.fromEntries(
    [...ids].map((agentId) => {
      const current = row[agentId] ?? { access: 'off', askFirst: true };
      const using = agentIds.includes(agentId);
      if (using && current.access === 'off') return [agentId, { ...current, access: 'read' }];
      if (!using && current.access !== 'off') return [agentId, { ...current, access: 'off' }];
      return [agentId, current];
    }),
  );
}

/** The mode the dialog opens in when the caller doesn't say. */
function defaultMode(integration: Integration | undefined): ConnectMode {
  const broken = integration?.accounts.find((account) => account.status !== 'connected');
  if (broken) return { kind: 'reconnect', accountId: broken.id };
  return integration?.accounts.length ? { kind: 'add' } : { kind: 'new' };
}

export const useIntegrations = create<IntegrationsState>((set, get) => {
  const patch = (id: ID, change: (integration: Integration) => Integration) =>
    set((state) => ({
      integrations: state.integrations.map((item) => (item.id === id ? change(item) : item)),
    }));

  const patchMcp = (id: ID, change: (server: McpServer) => McpServer) =>
    set((state) => ({
      mcpServers: state.mcpServers.map((item) => (item.id === id ? change(item) : item)),
    }));

  /** Applies an account change and keeps the access map in step with who may use it. */
  const change = (id: ID, update: (integration: Integration) => Integration) => {
    patch(id, (integration) => update(integration));
    const next = get().integrations.find((item) => item.id === id);
    if (!next) return;
    set((state) => ({
      access: { ...state.access, [id]: syncAccess(state.access[id] ?? {}, next.agentIds) },
    }));
  };

  const setAccess = (id: ID, agentId: ID, value: Partial<AgentAccess>) =>
    set((state) => {
      const row = state.access[id] ?? {};
      const current = row[agentId] ?? { access: 'off', askFirst: true };
      return { access: { ...state.access, [id]: { ...row, [agentId]: { ...current, ...value } } } };
    });

  return {
    integrations: [],
    mcpServers: [],
    agents: [],
    status: 'idle',
    access: {},
    drawerId: null,
    focusAccountId: null,
    connectId: null,
    connectMode: { kind: 'new' },
    mcpDialogOpen: false,
    logId: null,
    mcpPrefill: '',

    load: async () => {
      if (get().status !== 'idle') return;
      set({ status: 'loading' });
      try {
        const [integrations, mcpServers, agents] = await Promise.all([
          services.integrations.list(),
          services.integrations.mcpServers(),
          loadAgentViews(),
        ]);
        get().hydrate({ integrations, mcpServers, agents });
      } catch (error) {
        set({ status: isLegacyUnavailable(error) ? 'unavailable' : 'error' });
      }
    },

    hydrate: ({ integrations, mcpServers, agents }) =>
      set({
        integrations: integrations.map((item) =>
          summarize({
            ...item,
            accounts: item.accounts.map((account) => ({ ...account })),
            scopes: item.scopes.map((s) => ({ ...s })),
          }),
        ),
        mcpServers: [...mcpServers],
        agents,
        access: buildAccess(integrations, agents),
        status: 'ready',
      }),

    openDrawer: (drawerId, accountId) =>
      set({ drawerId, focusAccountId: drawerId ? (accountId ?? null) : null }),
    openConnect: (connectId, mode) =>
      set((state) => ({
        connectId,
        connectMode: mode ?? defaultMode(state.integrations.find((item) => item.id === connectId)),
      })),
    setMcpDialogOpen: (mcpDialogOpen, mcpPrefill = '') => set({ mcpDialogOpen, mcpPrefill }),
    openLog: (logId) => set({ logId }),

    connect: (id, mode) => {
      const integration = get().integrations.find((item) => item.id === id);
      if (!integration) return undefined;
      const how = mode ?? get().connectMode;
      if (how.kind === 'reconnect') {
        change(id, (item) => reconnectAccount(item, how.accountId));
        return get()
          .integrations.find((item) => item.id === id)
          ?.accounts.find((account) => account.id === how.accountId);
      }
      const account = nextAccount(integration);
      change(id, (item) => addAccount(item, account));
      return account;
    },

    disconnect: (id) => change(id, (integration) => summarize({ ...integration, accounts: [] })),

    disconnectAccount: (id, accountId) => change(id, (item) => removeAccount(item, accountId)),

    setDefaultAccount: (id, accountId) => change(id, (item) => setDefaultAccount(item, accountId)),

    grantAgents: (id, agentIds, accountId) =>
      change(id, (item) => {
        const target = accountId ?? item.accounts.find((account) => account.isDefault)?.id;
        return target ? setAccountAgents(item, target, agentIds) : item;
      }),

    toggleScope: (id, scopeId) =>
      patch(id, (integration) => ({
        ...integration,
        scopes: integration.scopes.map((scope) =>
          scope.id === scopeId ? { ...scope, granted: !scope.granted } : scope,
        ),
      })),

    setAgentAccess: (id, agentId, access) => {
      setAccess(id, agentId, { access });
      patch(id, (item) =>
        access === 'off' ? revokeAgent(item, agentId) : grantAgent(item, agentId),
      );
    },

    setAskFirst: (id, agentId, askFirst) => setAccess(id, agentId, { askFirst }),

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
