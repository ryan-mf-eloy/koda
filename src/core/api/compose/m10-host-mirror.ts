import { createReadStream } from 'node:fs';
import type { Readable } from 'node:stream';
import type { HostServices } from '@koda/contracts/rpc/connection-service';
import type { EngineRuns, MirrorArtifacts, MirrorFiles } from '../../engine';
import { createHostRuns, logJob, type HostRow, type HostRunsModule } from '../../hosts';
import { KodaError, type KodaErrorCode } from '../../kernel';
import type { ProviderNet } from '../../providers';
import type { Secrets } from '../../secrets';
import type { SyncOwner } from '../../status';
import type { Storage } from '../../storage';
import type { MirroredFiles } from '../../uploads';
import { late } from './late';
import type { DesktopHome } from './m10-home';
import type { HostRunsService } from './m10-host-runs';
import type { HostLinks } from './m10-hosts';
import { localModels } from './m10-local-models';
import { runBundles, type RunBundleDeps } from './m10-run-bundle';
import type { RunnerArea } from './runner';
import type { Kernel } from './types';

/**
 * The runs of this desktop on hosts that have a Core of their own (L24b §4.5, §4.6). The engine is
 * built before the links, so it gets a port that finds the module when it is first used.
 */

const DEFAULT_ON_HOST = 2;

/** States in which only `system.v1` of the host has an answer. */
const REFUSALS: Partial<Record<HostRow['core_state'], KodaErrorCode>> = {
  incompatible: 'host.core_incompatible',
  newer_on_host: 'host.core_newer',
};

export function hostMirror(k: Kernel, blobs: Pick<Storage['blobs'], 'pathOf'>) {
  const built = late<HostRunsModule>('runs on the Core of a host');
  const port = (): HostRunsModule['port'] => built.get().port;
  const hosts: HostRunsModule['port'] = {
    mirrors: (id) => port().mirrors(id),
    isSupported: (id, command) => port().isSupported(id, command),
    linked: (id) => port().linked(id),
    refusal: (id) => port().refusal(id),
    send: (tx, send) => port().send(tx, send),
    pendingInputs: (id) => port().pendingInputs(id),
    deleting: (id) => port().deleting(id),
    stop: (tx, runId) => port().stop(tx, runId),
    control: (runId, action) => port().control(runId, action),
    steer: (runId, input) => port().steer(runId, input),
    rewind: (id, input) => port().rewind(id, input),
    checkpoint: (id, messageId) => port().checkpoint(id, messageId),
    delete: (tx, id, messageId) => port().delete(tx, id, messageId),
    react: (id, messageId, reaction) => port().react(id, messageId, reaction),
    continueQueue: (id) => port().continueQueue(id),
    closed: (tx, id, options) => port().closed(tx, id, options),
    shown: (tx, id, messageId) => port().shown(tx, id, messageId),
    moved: (tx, runId, to) => port().moved(tx, runId, to),
  };
  const hostsOfFile = k.db.conn
    .prepare(
      `select distinct s.host_id from mirror_blobs b join messages m on m.id = b.message_id
         join sessions s on s.id = m.session_id
        where b.blob_id = ? and s.sync_state in ('live', 'behind')`,
    )
    .pluck();
  const conversation = k.db.conn.prepare('select host_id from conversations where id = ?');
  const waiting = k.db.conn
    .prepare("select exists (select 1 from host_runs where host_id = ? and state = 'outbox')")
    .pluck();
  const jobs = k.db.conn
    .prepare("select target_id from sync_jobs where kind = 'host-log' order by id")
    .pluck();

  return {
    /** For the engine. */
    link: (files: MirrorFiles, artifacts: MirrorArtifacts) => ({
      ...{ hosts, mirrorFiles: files, mirrorArtifacts: artifacts },
    }),

    build(
      deps: Omit<RunBundleDeps, 'files' | 'secrets' | 'net'> & {
        net: Pick<ProviderNet, 'keyOrigin' | 'checkBaseUrl'>;
        secrets: Pick<Secrets, 'store' | 'vault'>;
        storage: Pick<Storage, 'blobs'>;
        files: MirroredFiles;
        engine: EngineRuns;
        links: HostLinks;
        runs: Pick<HostRunsService, 'meet'>;
        titles: RunnerArea['titles'];
      },
    ) {
      const { m3, storage, engine, links } = deps;
      const { rows, cores } = links;
      const { killSwitch } = m3.safety;
      const logger = k.logger.child({ module: 'host-runs' });
      const meet = (hostId: string) => {
        // In safe mode nothing connects by itself.
        if (k.config.safeMode) return;
        // The host says what is wrong, and the run waits.
        deps.runs.meet(hostId).then(
          () => links.useCore(hostId),
          () => undefined,
        );
      };
      const module = createHostRuns({
        ...{ db: k.db, clock: k.clock, ids: k.ids, logger, publisher: k },
        ...{ cores, sync: cores.sync, mirrors: engine.mirrors, files: deps.files, meet },
        blobs: storage.blobs,
        bundles: runBundles(k, deps),
        local: localModels(deps.net, links),
        hasCore: (hostId) => rows.find(hostId)?.mode === 'remote-core',
        refusal: (hostId) => REFUSALS[rows.find(hostId)?.core_state ?? 'none'],
        concurrency: (hostId) => rows.find(hostId)?.concurrency ?? DEFAULT_ON_HOST,
        killEngaged: () => k.config.safeMode || killSwitch.isEngaged(),
        raiseTaint: (tx, sessionId, state) =>
          m3.guardrails.policy.taint.raise(sessionId, state, 'host', tx),
        completed(runId) {
          deps.titles.afterFirstReply(runId).catch((error: unknown) => {
            logger.warn('no title for a conversation on a host', { runId, error });
          });
        },
      });
      built.set(module);
      links.waitsForCore((hostId) => waiting.get(hostId) === 1);
      links.onLeft((tx, hostId, reason) => {
        module.left(tx, hostId, reason);
        if (reason === 'host_removed') module.forget(tx, hostId);
      });
      const offs = [
        killSwitch.subscribe((engaged) => {
          if (!engaged) module.poke();
        }),
        deps.secrets.vault.onUnlocked(() => module.unlocked()),
      ];
      k.bus.on('core.stopping', stop);
      function stop(): void {
        for (const off of offs.splice(0)) off();
        module.stop();
      }

      const sync: SyncOwner = {
        kind: 'host-log',
        runNow(ids) {
          const wanted = (jobs.all() as string[]).filter((id) => !ids || ids.includes(logJob(id)));
          for (const hostId of wanted) {
            if (cores.current(hostId)) module.look(hostId);
            else meet(hostId);
            cores.retry(hostId);
          }
          return { started: wanted.length };
        },
      };

      return {
        ...{ start: module.start, stop, sync, poke: module.poke },
        headers: module.headers,
        /** "Continue" on a conversation whose copy was cut from its host (L24b §5.16). */
        reattach(conversationId: string) {
          const row = conversation.get(conversationId) as { host_id: string | null } | undefined;
          if (!row) throw new KodaError('conversation.not_found', { params: { conversationId } });
          const { host_id: hostId } = row;
          if (hostId === null) throw new KodaError('host.unsupported_operation');
          // A host without a Core gets one for the next message (§4.3).
          const there = rows.find(hostId)?.core_state !== 'none';
          if (port().mirrors(hostId) && there && !cores.current(hostId))
            throw new KodaError(port().refusal(hostId) ?? 'host.offline', { params: { hostId } });
          return k.db.write((tx) => {
            const sessionId = engine.mirrors.reopen(tx, conversationId);
            if (!sessionId) throw new KodaError('host.unsupported_operation');
            return { value: { sessionId }, changeSeq: k.feed.head() };
          });
        },
      };
    },

    /** The bytes of a file that an agent made there (L14 §5.6). */
    async read(hostId: string, blobId: string): Promise<Readable> {
      if (!built.isSet() || !(await built.get().fetch(hostId, blobId)))
        throw new KodaError('host.offline', { params: { hostId } });
      return createReadStream(blobs.pathOf(blobId));
    },

    /** A file that only a host has comes when somebody looks at it (L24b §5.16). */
    async arrive(blobId: string): Promise<void> {
      if (!built.isSet()) return;
      for (const hostId of hostsOfFile.all(blobId) as string[])
        await built.get().fetch(hostId, blobId);
    },
  };
}
export type HostMirror = ReturnType<typeof hostMirror>;

/** `hosts.*` with what is about the copies of sessions. */
export function withMirrors(
  services: HostServices,
  mirrored: ReturnType<HostMirror['build']> | undefined,
  home?: Pick<DesktopHome, 'resolveDeferred'>,
): HostServices {
  const update = services.hosts?.update;
  if (!mirrored || !update) return services;
  return {
    ...services,
    hosts: {
      ...services.hosts,
      async update(input, caller) {
        const answer = await update(input, caller);
        // It may take more runs at once now.
        mirrored.poke();
        return answer;
      },
      ...(home ? { resolveDeferred: home.resolveDeferred } : {}),
      reattachMirror: ({ conversationId }) => Promise.resolve(mirrored.reattach(conversationId)),
    },
  };
}
