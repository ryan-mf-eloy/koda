import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { EffortLevelSchema } from '@koda/contracts/entities/common';
import type { Agents } from '../../agents';
import {
  createEngineRuns,
  type ConversationsModule,
  type EngineRuns,
  type ModelCheck,
  type RunAgent,
} from '../../engine';
import type { SettingsService } from '../../settings';
import type { SessionsFacade } from '../routes/sessions';
import type { Kernel } from './types';

/** Default `provider_connections.max_concurrent_runs` when a row has none (L06 §5.4). */
const DEFAULT_CONNECTION_LIMIT = 4;
const DEFAULT_GLOBAL_LIMIT = 6;

/**
 * Step 8 of the M3 breakdown §2.5 (package S): sessions, runs, the log, the scheduler and the
 * session streams over the agents directory, the settings' `runs.globalLimit` and the provider
 * connections' `max_concurrent_runs`. The kill switch (A) and taint (G) are composed by their
 * packages; until then the switch is never engaged and no taint is copied.
 */
export function buildEngineRuns(
  k: Kernel,
  deps: {
    agents: Agents;
    engine: ConversationsModule;
    settings: SettingsService;
    modelCheck: ModelCheck | undefined;
  },
): { runs: EngineRuns; facade: SessionsFacade } {
  const agentRow = k.db.conn.prepare('select task_limit, effort from agents where id = ?');
  const nameRow = k.db.conn.prepare(
    "select id from agents where name_key = ? and state not in ('archived', 'deleting')",
  );
  const connectionRow = k.db.conn
    .prepare('select max_concurrent_runs from provider_connections where id = ?')
    .pluck();
  const agent = (id: string): RunAgent | undefined => {
    const ref = deps.agents.directory.get(id);
    if (!ref) return undefined;
    const row = agentRow.get(id) as { task_limit: number; effort: string } | undefined;
    return {
      id: ref.id,
      name: ref.name,
      state: ref.state,
      taskLimit: row?.task_limit ?? 2,
      providerConnectionId: ref.providerId,
      modelId: ref.modelId,
      effort: EffortLevelSchema.safeParse(row?.effort).data ?? 'medium',
      permissionMode: ref.permissionMode,
    };
  };
  let globalLimit: number = DEFAULT_GLOBAL_LIMIT;
  const loadLimit = () =>
    void deps.settings.settings.get('runs.globalLimit').then(
      (value) => {
        globalLimit = value;
      },
      () => undefined,
    );
  loadLimit();
  deps.settings.settings.subscribe((change) => {
    if (change.key === 'runs.globalLimit') loadLimit();
  });
  const exportsDir = join(k.opened.layout.root, 'exports');
  const runs = createEngineRuns({
    db: k.db,
    feed: k.feed,
    events: k.events,
    clock: k.clock,
    ids: k.ids,
    logger: k.logger,
    bus: { emit: (name, payload) => k.bus.emit(name, payload) },
    bootId: k.facts.bootId,
    agents: {
      get: agent,
      find(handle) {
        const id = nameRow.pluck().get(handle.toLowerCase()) as string | undefined;
        return id ? agent(id) : undefined;
      },
    },
    killSwitch: { isEngaged: () => false },
    taint: { seed: () => undefined },
    limits: {
      maxConcurrentRuns: (id) =>
        (connectionRow.get(id) as number | null | undefined) ?? DEFAULT_CONNECTION_LIMIT,
    },
    settings: { globalLimit: () => globalLimit },
    exportTarget: {
      async write(fileName, content) {
        await mkdir(exportsDir, { recursive: true, mode: 0o700 });
        const path = join(exportsDir, fileName);
        await writeFile(path, content, { mode: 0o600 });
        return path;
      },
    },
    ...(deps.modelCheck ? { models: deps.modelCheck } : {}),
    readConversation: (id) => deps.engine.service.get(id),
  });
  deps.engine.attachRuns(runs.conversationRuns);
  if (!k.config.safeMode) runs.scheduler.start();
  return { runs, facade: runs.service };
}
