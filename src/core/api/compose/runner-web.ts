import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import {
  createMediaAllowlist,
  createSystemGuardedFetch,
  type GuardedFetch,
  type SessionPorts,
} from '../../provider-net';
import type { Secrets } from '../../secrets';
import type { Storage } from '../../storage';
import {
  createBlockMedia,
  createLinkPreviews,
  renderBlockTool,
  requestSecretTool,
  webFetchTool,
  webSearchTool,
  type AnyToolSpec,
  type NativeToolSpec,
  type SessionEventSink,
} from '../../tools';
import {
  createLocalWorkspace,
  rootsGuard,
  type StreamingSpawner,
  type Workspace,
} from '../../workspace';
import { KodaError } from '../../kernel';
import type { Kernel } from './types';

/**
 * U's web and secret tools in T's registry (M3 breakdown §2.5 step 9, package N2): `web_fetch`
 * and `render_block` through `net.guardedFetch` (L03 §5.11; its own transport, never the provider
 * funnel), `request_secret` over the vault's agent forms (refs only, L03 §5.4), and `web_search`.
 * `SessionPorts.forSession` is the loopback ports held by the session's own running shell jobs
 * (and their children), the only loopback a `web-fetch` may reach. No Koda listener is a job's
 * child, so `kodaPorts` lists none at M3 (the remote server and OAuth listeners arrive later).
 *
 * `web_search` is provider-native only (R109, Q9) and the native runtime does not declare a
 * provider's search tool yet, so it is registered but never exposed (never a call-time failure).
 */
export function webTools(
  k: Kernel,
  deps: {
    secrets: Pick<Secrets, 'agentForms'>;
    storage: Pick<Storage, 'blobs'>;
    events: SessionEventSink;
    spawner: StreamingSpawner;
    sandbox: Workspace['capabilities']['sandbox'];
    /** The run's workspace during a call (set by the adapter). */
    workspaces: Map<string, Workspace>;
  },
): {
  guarded: GuardedFetch & { close(): void };
  sessionPorts: SessionPorts;
  specs(adapt: <I, O>(spec: NativeToolSpec<I, O>) => AnyToolSpec): AnyToolSpec[];
} {
  const jobPids = k.db.conn
    .prepare(
      "select pid from shell_jobs where session_id = ? and status = 'running' and pid is not null",
    )
    .pluck();
  // A workspace with no roots: only `listListeningPorts` is used (it reads the process table).
  const probe = createLocalWorkspace({
    guard: rootsGuard({ readRoots: [], writeRoots: [], denylist: [] }),
    clock: k.clock,
    token: () => randomBytes(4).toString('hex'),
    trashDir: join(k.config.dataDir, 'trash'),
    sandbox: deps.sandbox,
    spawner: deps.spawner,
  });
  const sessionPorts: SessionPorts = {
    async forSession(sessionId) {
      const pids = jobPids.all(sessionId) as number[];
      return pids.length === 0 ? [] : probe.listListeningPorts(pids);
    },
  };
  const network = k.ports.network ?? {};
  const allowlist = createMediaAllowlist(k.db);
  const guarded = createSystemGuardedFetch({
    clock: k.clock,
    proxy: network.proxy,
    resolver: network.resolver,
    sessionPorts,
    kodaPorts: { list: () => [] },
    mediaAllowlist: allowlist,
  });
  const media = createBlockMedia({
    guarded,
    allowlist,
    blobs: deps.storage.blobs,
    workspace: (ctx) => {
      const ws = deps.workspaces.get(ctx.runId);
      if (!ws) throw new KodaError('core.internal', { detail: 'no workspace for the run' });
      return ws;
    },
  });
  const previews = createLinkPreviews({ guarded, allowlist, media });
  const agentExists = k.db.conn.prepare('select 1 from agents where id = ?').pluck();
  return {
    guarded,
    sessionPorts,
    specs: (adapt) => [
      adapt(webFetchTool({ guarded, clock: k.clock })),
      adapt(webSearchTool()),
      adapt(
        renderBlockTool({
          media,
          previews,
          agentExists: (id) => agentExists.get(id) !== undefined,
        }),
      ),
      adapt(requestSecretTool({ db: k.db, forms: deps.secrets.agentForms, events: deps.events })),
    ],
  };
}
