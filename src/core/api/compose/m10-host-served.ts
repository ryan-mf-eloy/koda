import * as z from 'zod';
import type { EngineRuns } from '../../engine';
import {
  createHostRunServices,
  type HostRunServices,
  type RunSnapshot,
} from '../../host-side/runs';
import { KodaError } from '../../kernel';
import type { ModelPolicyModule } from '../../model-policy';
import type { DesktopServer } from '../../provider-net';
import type { ProviderNet } from '../../providers';
import type { Secrets } from '../../secrets';
import type { SkillsModule } from '../../skills';
import type { Storage } from '../../storage';
import type { AvailabilityCtx } from '../../tools';
import { hostModelPolicy } from './m10-host-models';
import { hostSnapshot, type HostCheckouts } from './m10-host-snapshot';
import { serversOfDesktop } from './m10-local-models';
import { late } from './late';
import type { Kernel } from './types';

/**
 * What the Core of a host does otherwise than the one of a desktop (L24b §2.7, §5.15). It works
 * only for its desktop, with what the desktop sends. A desktop has none of this.
 */
export interface ServedByHost {
  policy(module: ModelPolicyModule): ModelPolicyModule;
  /** Only the tools that the bundle of the run names (L24b §5.15). */
  offered(name: string, ctx: AvailabilityCtx): boolean;
  onQueued: HostRunServices['onQueued'];
  onLogged: HostRunServices['onLogged'];
  onFinished(runId: string): void;
  /** The way to a model server of the desktop. */
  desktopServer: DesktopServer;
  /** Says whether the desktop is there, once somebody listens for it. */
  linkedBy(linked: () => boolean): void;
  serve(deps: {
    engine: EngineRuns;
    net: Pick<ProviderNet, 'probe'>;
    storage: Storage;
    secrets: Secrets;
    skills: Pick<SkillsModule, 'refresh'>;
    checkouts: HostCheckouts;
  }): HostRunServices & { snapshot: RunSnapshot };
}

const Names = z.array(z.string());
/** Runs whose tools are kept in memory. More than that never work at the same time. */
const KEPT = 64;

/** A run that began inside another one works with what that one was given. */
export function bundleOwner(conn: Kernel['db']['conn']) {
  const find = conn
    .prepare(
      `with recursive up(id, n) as (values (?, 0) union all
         select r.parent_run_id, n + 1 from up join runs r on r.id = up.id
          where r.parent_run_id is not null and n < 16)
       select l.run_id from up join link_runs l on l.run_id = up.id
        where l.bundle_json is not null order by up.n limit 1`,
    )
    .pluck();
  return (runId: string) => find.get(runId) as string | undefined;
}

export function servedByHost(k: Kernel): ServedByHost | undefined {
  if (k.config.hostNamespace === undefined) return undefined;
  const services = late<HostRunServices>('runs of the desktop');
  const names = new Map<string, ReadonlySet<string>>();
  let linked = () => false;
  const givenTo = bundleOwner(k.db.conn);
  const bundled = k.db.conn
    .prepare("select json_extract(bundle_json, '$.tools.names') from link_runs where run_id = ?")
    .pluck();

  function toolsOf(runId: string): ReadonlySet<string> {
    const id = givenTo(runId);
    if (id === undefined) return new Set();
    const known = names.get(id);
    if (known) return known;
    const found = new Set(Names.parse(JSON.parse(String(bundled.get(id)))));
    if (names.size >= KEPT) names.delete(names.keys().next().value ?? '');
    names.set(id, found);
    return found;
  }

  return {
    policy: (module) => hostModelPolicy(k.db, module),
    offered: (name, { runId }) => runId === undefined || toolsOf(runId).has(name),
    onQueued: (tx, runId) => services.get().onQueued(tx, runId),
    onLogged: (sessionId) => services.get().onLogged(sessionId),
    onFinished: (runId) => services.get().onFinished(runId),
    desktopServer: serversOfDesktop(k, () => linked()),
    linkedBy(live) {
      linked = live;
    },
    serve({ engine, net, storage, secrets, skills, checkouts }) {
      const { held } = secrets;
      if (!held) throw new KodaError('core.internal', { detail: 'a host without lent keys' });
      const { blobs } = storage;
      held.onLent(() => engine.scheduler.poke());
      const snapshot = hostSnapshot(k, {
        ...{ net, blobs, written: () => skills.refresh() },
        checkouts,
      });
      const served = createHostRunServices({
        ...{ db: k.db, clock: k.clock, logger: k.logger.child({ module: 'host-runs' }) },
        ...{ engine, blobs, snapshot, credentials: held },
        changeSeq: () => k.feed.head(),
      });
      services.set(served);
      return { ...served, snapshot };
    },
  };
}
