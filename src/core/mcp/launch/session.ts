import { KodaError, type CancelTimer } from '../../kernel';
import type { McpPeer, McpServerPolicy } from '../ports';
import { readServer, type Server } from './records';
import type { Deps, Preview } from './prepare';
import type { ServerLogs } from './logs';
import { launchPolicy, openEndpoint } from './endpoint';
type Reason = 'preview' | 'use';
type Opened = Awaited<ReturnType<typeof openEndpoint>>;
export interface Session {
  row: Server;
  peer: McpPeer;
  policy: McpServerPolicy;
  open: Opened;
  active: number;
  idle?: CancelTimer;
  ping?: CancelTimer;
}
export async function openSession(
  d: Deps,
  row: Server,
  logs: ServerLogs,
  controller: AbortController,
  reason: Reason,
  preview?: Preview,
  draft = false,
): Promise<Session> {
  const policy = launchPolicy(row);
  const { signal } = controller;
  const open = await openEndpoint(d, row, logs, signal, preview);
  const timeout = d.clock.setTimer(row.pins.lockHash ? 60000 : 30000, () =>
    controller.abort(new KodaError('mcp.initialize_timeout')),
  );
  let peer: McpPeer | undefined;
  try {
    if (signal.aborted) throw new KodaError('rpc.cancelled');
    peer = await d.dialer.connect(policy, open.endpoint, signal);
    if (reason === 'use') await d.onReady(peer, policy);
    if (signal.aborted) throw signal.reason;
    if (!draft && readServer(d, row.id).hash !== row.hash) throw new KodaError('mcp.hash_stale');
    const s = { row, policy, peer, open, active: 0 };

    return s;
  } catch (error) {
    await peer?.close().catch(() => {});
    await open.close();
    if (signal.reason instanceof KodaError) throw signal.reason;
    throw error;
  } finally {
    timeout();
  }
}
