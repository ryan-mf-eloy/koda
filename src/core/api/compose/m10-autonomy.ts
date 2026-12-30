import { randomBytes } from 'node:crypto';
import { dirname } from 'node:path';
import type { WriteTx } from '../../db';
import type { EngineRuns } from '../../engine';
import type { KillSwitchService } from '../../guardrails';
import { createHostAutonomy, refreshAtVendor, type HostAutonomy } from '../../host-side/autonomy';
import type { HostlinkServices } from '../../host-side/link';
import type { RunSnapshot } from '../../host-side/runs';
import { createHostVault, posixGuard, windowsGuard, type HostVault } from '../../host-side/vault';
import { KodaError } from '../../kernel';
import { createConnectionTransport, type ConnectionTransport } from '../../provider-net';
import type { Secrets } from '../../secrets';
import type { Storage } from '../../storage';
import type { AutomationEngine, AutomationsDeps } from '../../work/automations';
import type { HostRoom } from '../../host-side/room';
import { late } from './late';
import type { RemoteAccess } from './m10-remote';
import { hostRoom, withRoom } from './m10-room';
import type { buildAutomations } from './m7-automations';
import type { Kernel } from './types';

/**
 * "Run on its own" on the host (L24b §5.33): its vault, the policy that it holds, and the engine
 * of its automations. A desktop has none of this.
 */

export interface AloneArea {
  vault: HostVault;
  autonomy: HostAutonomy;
  services: Pick<HostlinkServices, 'autonomy' | 'vault' | 'deviceRoom'>;
  /** Where paired devices answer this host (§5.18.1). */
  room: HostRoom;
  /** For `buildAutomations`: this host fires only what it may fire now. */
  elsewhere: NonNullable<AutomationsDeps['elsewhere']>;
  engine(base: AutomationEngine): AutomationEngine;
  /** After every reconcile (package E1). */
  reconciled(): void;
  connect(automations: ReturnType<typeof buildAutomations>): void;
  stop(): void;
}

function transportOf(k: Kernel) {
  const network = k.ports.network;
  if (__KODA_TEST_HOOKS__) {
    const fixture = k.overrides.connections?.transport;
    const send: ConnectionTransport['send'] = (request, policy) =>
      fixture ? fixture.send(request, policy) : Promise.reject(new KodaError('net.unreachable'));
    return { send, close: () => undefined };
  }
  return createConnectionTransport({
    ...{ clock: k.clock, proxy: network?.proxy, resolver: network?.resolver },
  });
}

/** `host.vault_used`: which run opened which entries, and never a value (L03 §5.1.1). */
const audit = (k: Kernel, tx: WriteTx, use: Parameters<HostVault['use']>[0]) =>
  void k.events.append(tx, {
    name: 'host.vault_used',
    principal: 'system',
    audit: true,
    payload: { hostId: 'hst_local', ...use, refs: [...use.refs] } as never,
    ...{ entityKind: 'host', entityId: 'hst_local' },
  });

/** What stops waiting when the desktop allows it again: its schedule goes on from now. */
const IDLE = `select id from automations
  where enabled = 1 and trigger_kind = 'schedule' and next_run_at is null`;

export function hostAlone(
  k: Kernel,
  deps: {
    engine: EngineRuns;
    snapshot: RunSnapshot;
    storage: Storage;
    secrets: Secrets;
    killSwitch: Pick<KillSwitchService, 'isEngaged' | 'engage'>;
    remote(): RemoteAccess;
  },
): AloneArea {
  const { hostNamespace: namespace } = k.config;
  const { held, redactor } = deps.secrets;
  if (namespace === undefined || !held)
    throw new KodaError('core.internal', { detail: 'not a host' });
  const logger = k.logger.child({ module: 'host-autonomy' });
  const automations = late<ReturnType<typeof buildAutomations>>('automations of a host');
  const transport = transportOf(k);
  const vault = createHostVault({
    ...{ db: k.db, meta: k.meta, clock: k.clock, logger, redactor, namespace },
    folder: dirname(k.opened.layout.root),
    guard:
      k.ports.runtime.platform === 'win32'
        ? windowsGuard(process.env['SystemRoot'] ?? 'C:\\Windows')
        : posixGuard(process.getuid?.()),
    random: (size) => randomBytes(size),
    used: (tx, use) => audit(k, tx, use),
  });
  const room = hostRoom(k, { vault, remote: deps.remote });
  const autonomy = createHostAutonomy({
    ...{ db: k.db, clock: k.clock, ids: k.ids, logger, held },
    vault: {
      ...vault,
      wipe(reason) {
        vault.wipe(reason);
        // Nobody asked for this end, so nobody waits for it.
        if (reason)
          void room.vaultChanged(true).catch((error: unknown) => {
            logger.error('the room of this host did not close', { error });
          });
      },
    },
    ...{ engine: deps.engine, snapshot: deps.snapshot, blobs: deps.storage.blobs },
    killSwitch: {
      isEngaged: () => deps.killSwitch.isEngaged(),
      engage: async () => void (await deps.killSwitch.engage(`host:${namespace}`)),
    },
    refresh: refreshAtVendor({ clock: k.clock, transport }),
    wake() {
      // In safe mode nothing fires.
      if (!automations.isSet()) return;
      const { handOver, modelsChanged } = automations.get();
      const now = k.clock.now();
      const idle = (k.db.conn.prepare(IDLE).pluck().all() as string[]).filter(autonomy.fires);
      if (idle.length)
        k.db.write((tx) => {
          for (const id of idle) handOver.restart(tx, id, now);
        });
      modelsChanged();
    },
  });

  return {
    ...{ vault, autonomy, room },
    services: withRoom(
      {
        autonomy: autonomy.services,
        vault: {
          put: (input) => {
            vault.put(input);
            return { ok: true };
          },
          delete: ({ refs }) => {
            vault.delete(refs);
            return { ok: true };
          },
          list: () => ({ entries: vault.list() as never }),
        },
      },
      room,
    ),
    reconciled: () => autonomy.reconciled(),
    elsewhere: {
      fires: (id) => !autonomy.fires(id),
      changed: () => undefined,
      start: () => Promise.reject(new KodaError('host.offline')),
      view: () => ({}),
      webhook: () => undefined,
    },
    engine: (base) => ({
      ...base,
      // The models of a template are asked when it is prepared.
      ready: () => true,
      prepare: (id) => autonomy.firing.prepare(id),
      open: (tx, { automationId }) => autonomy.firing.open(tx, automationId),
      setModel: () => undefined,
      start: (tx, request) => autonomy.firing.start(tx, request),
      // The intake of a host comes with its installs (package E1).
      startExternal: () => ({ status: 'refused', code: 'host.unsupported_operation' }),
    }),
    connect(made) {
      automations.set(made);
      if (!k.config.safeMode) autonomy.start();
    },
    stop() {
      autonomy.stop();
      transport.close();
    },
  };
}
