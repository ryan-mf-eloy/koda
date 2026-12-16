import { create } from 'zustand';
import type { ConnectMode } from '@/services/integrations';
import type { McpServerView } from '@/services/integrations';
import type { McpServer } from '@/domain';
import { runCommand } from '@/services/data/hooks';
import { getDataLayer } from '@/services/data/runtime';

interface IntegrationsState {
  drawerId: string | null;
  focusAccountId: string | null;
  connectId: string | null;
  hostFlowId?: string;
  connectMode: ConnectMode;
  mcpDialogOpen: boolean;
  logId: string | null;
  mcpPrefill: string;
  openDrawer: (id: string | null, accountId?: string) => void;
  openConnect: (id: string | null, mode?: ConnectMode, hostFlowId?: string) => void;
  setMcpDialogOpen: (open: boolean, prefill?: string) => void;
  openLog: (id: string | null) => void;
  addMcp: (server: McpServer) => void;
  toggleMcp: (id: string) => void;
  restartMcp: (id: string) => void;
  removeMcp: (id: string) => void;
}

function refresh() {
  getDataLayer().cache.invalidateCollection('mcp');
}
type ServerId = McpServerView['id'];

export const useIntegrations = create<IntegrationsState>((set) => ({
  drawerId: null,
  focusAccountId: null,
  connectId: null,
  connectMode: { kind: 'new' },
  mcpDialogOpen: false,
  logId: null,
  mcpPrefill: '',
  openDrawer: (drawerId, accountId) =>
    set({ drawerId, focusAccountId: drawerId ? (accountId ?? null) : null }),
  openConnect: (connectId, connectMode = { kind: 'new' }, hostFlowId) =>
    set({ connectId, connectMode, hostFlowId }),
  setMcpDialogOpen: (mcpDialogOpen, mcpPrefill = '') => set({ mcpDialogOpen, mcpPrefill }),
  openLog: (logId) => set({ logId }),
  restartMcp: (id) => void runCommand('mcp.restart', { id: id as ServerId }).then(refresh, refresh),
  removeMcp: (id) =>
    void runCommand('mcp.removeServer', { id: id as ServerId }).then(refresh, refresh),
  toggleMcp: (id) => {
    const server = getDataLayer()
      .cache.all()
      .filter((entry) => entry.path === 'mcp.listServers')
      .flatMap((entry) => entry.pages)
      .flatMap((page) => page.items as McpServerView[])
      .find((row) => row.id === id);
    if (server)
      void runCommand('mcp.setEnabled', { id: server.id, enabled: !server.enabled }).then(
        refresh,
        refresh,
      );
  },
  addMcp: ({ name, transport, endpoint }) => {
    void runCommand('mcp.createServer', {
      name,
      transport,
      scope: { kind: 'workspace' },
      ...(transport === 'http'
        ? { url: endpoint }
        : { launch: { kind: 'binary', command: endpoint } }),
    }).then(refresh, refresh);
  },
}));
