import { join } from 'node:path';
import { o200kCount } from '../../context';
import type { EngineRuns } from '../../engine';
import { KodaError } from '../../kernel';
import {
  createEmbeddings,
  createLocalInference,
  createMemory,
  type MemoryDeps,
} from '../../memory';
import type { ModelPolicy } from '../../model-policy';
import { modelDownloader, type GuardedFetch, type ProviderNet } from '../../provider-net';
import type { Secrets } from '../../secrets';
import type { Storage } from '../../storage';
import type { buildContent } from './content';
import type { Late } from './late';
import type { M3Area } from './m3';
import type { mediaPolicy } from './media-policy';
import { cryptoRandom } from './runner-tools';
import type { Kernel } from './types';

interface Deps {
  storage: Storage;
  content: ReturnType<typeof buildContent>;
  m3: M3Area;
  policy: ModelPolicy;
  net: ProviderNet;
  models: ReturnType<typeof mediaPolicy>;
  secrets: Secrets;
  guarded(): GuardedFetch;
  runs: Late<EngineRuns>;
}

function memoryWriter(runs: Late<EngineRuns>): MemoryDeps['appendBlock'] {
  return (tx, { messageId, replacesApprovalId, ...entry }) => {
    const block = { type: 'memory' as const, ...entry };
    const writer = runs.get().writer;
    const prior = replacesApprovalId ?? (entry.status === 'pending' ? undefined : entry.approvalId);
    if (!prior) {
      writer.appendIn(tx, messageId, block);
      return;
    }
    // A decision may arrive after an edit or a restart. Only the referenced proposal owns the card.
    const index = tx.conn
      .prepare(
        `SELECT b.key FROM messages m, json_each(m.blocks) b
      WHERE m.id=? AND b.value->>'type'='memory' AND b.value->>'memoryId'=?
      AND b.value->>'approvalId'=? AND b.value->>'status'='pending'`,
      )
      .pluck()
      .get(messageId, entry.memoryId, prior);
    if (typeof index === 'number') writer.updateIn(tx, messageId, index, block, 'memory.approval');
  };
}

export function buildLibraries(k: Kernel, d: Deps) {
  const { db, feed, events, domainBus, clock, ids, meta, settings, logger } = k;
  const { storage, m3, models } = d;
  const common = {
    db,
    feed,
    events,
    domainBus,
    clock,
    ids,
    meta,
    settings,
    quota: storage.accounting,
    estimateTokens: o200kCount,
  };
  const cacheDir = join(d.content.resources.dataDir, 'cache', 'models');
  const embeddings = createEmbeddings({
    ...common,
    cacheDir,
    provider: models.embeddings,
    vectorEnabled: db.vector,
    local: createLocalInference({
      clock,
      dbFile: k.opened.layout.db,
      cacheDir,
      workerUrl: new URL(
        import.meta.url.endsWith('.ts')
          ? '../../../../out/test-readers/embedder-worker.mjs'
          : './embedder-worker.js',
        import.meta.url,
      ),
    }),
    async download(url, bytes, signal) {
      if (__KODA_TEST_HOOKS__ && k.ports.network?.testProviderBase)
        throw new KodaError('embedding.download_failed');
      return modelDownloader(d.guarded())(url, bytes, signal);
    },
  });
  const memory = createMemory({
    ...common,
    embeddings,
    logger,
    random: cryptoRandom,
    dayOf: m3.safety.budgets.dayOf,
    approvals: m3.safety.approvals,
    taint: m3.guardrails.policy.taint,
    redactor: d.secrets.redactor,
    policy: d.policy,
    net: d.net,
    permit: models.permit,
    appendBlock: memoryWriter(d.runs),
  });
  let stopping: Promise<void> | undefined;
  return {
    memory,
    embeddings,
    services: { memory: memory.service },
    resources: { memory },
    resolveApproval: memory.resolveApproval,
    async recover() {
      if (!k.config.safeMode) await embeddings.start();
    },
    start() {
      memory.start();
    },
    close() {
      return (stopping ??= memory.close().finally(() => embeddings.close()));
    },
  };
}
