import { join } from 'node:path';
import { load } from 'sqlite-vec';
import { vi } from 'vitest';
import type { FakeClock } from '../kernel';
import { createSettingsRepository, createKernelMeta, createEventStore } from '../db';
import { createDomainBus } from '../kernel';
import {
  createEmbeddings,
  vectorAvailable,
  type EmbeddingDeps,
  type EmbeddingProvider,
  type Embeddings,
  type Retrieval,
} from './index';
export const caller = { principal: 'local-desktop', clientId: 'test' } as const;
const vector = () => new Float32Array(128).fill(1);
export const respond: EmbeddingProvider['embed'] = async ({ texts }) => texts.map(vector);
type Fixture = Pick<EmbeddingDeps, 'db' | 'feed' | 'ids'> & {
  clock: FakeClock;
  dir: string;
  close(): void;
};
export function embeddingFixture(
  t: Fixture,
  agentId: string,
  end: (() => Promise<void>)[],
  extension: boolean,
) {
  const { conn } = t.db;
  if (extension && !vectorAvailable(conn)) load(conn);

  const embed = vi.fn(respond);
  const permit = vi.fn(async () => true);
  const download = vi.fn(async (_url: string, n: number) => new Uint8Array(n));
  const profile = vi.fn(() => ({
    revision: '1',
    dimensions: 128,
    recallFloor: 0.35,
    vectorOnlyFloor: 0.5,
  }));
  const applyDelta = vi.fn();
  const deps: EmbeddingDeps = {
    ...t,
    domainBus: createDomainBus(),
    settings: createSettingsRepository(t),
    events: createEventStore(t),
    meta: createKernelMeta(t),
    local: { embed: vi.fn(), ocr: vi.fn(), close: vi.fn() },
    provider: { embed, profile, permit, estimateCost: () => null },
    quota: { assertQuota: vi.fn(), reserve: vi.fn(), reserveWorkspace: vi.fn(), applyDelta },
    cacheDir: join(t.dir, 'cache'),
    download,
    estimateTokens: () => 3,
    vectorEnabled: extension,
  };
  let service: Embeddings = createEmbeddings(deps);
  end.push(async () => {
    await service.close();
    t.close();
  });
  const status = async () => service.service.embeddingStatus({}, caller);
  const set = (model = 'one', confirmEstimate = false) =>
    service.service.setEmbeddingModel(
      { kind: 'provider', providerId, model, confirmEstimate },
      caller,
    );
  const providerId = t.ids.next('prv');
  const none = () => service.service.setEmbeddingModel({ kind: 'none' }, caller);
  const input: Retrieval = {
    corpus: 'memory',
    agentId,
    mode: 'auto',
    query: 'pessoal',
    limit: 5,
    runId: t.ids.next('run'),
  };
  function memory(content = 'pessoal') {
    return t.db.write(() => {
      const key = t.ids.next('mem');
      return Number(
        conn
          .prepare(
            `INSERT INTO memories(id,scope,agent_id,kind,title,content,source,status,content_hash,created_at,updated_at)
 VALUES(?,'agent',?,'fact','title',?,'user','active',?,0,0)`,
          )
          .run(key, agentId, content, key.padEnd(64, '0')).lastInsertRowid,
      );
    });
  }
  function chunk(tokens = 3, text = 'pessoal', headingPath = 'title', hash = 'hash') {
    return t.db.write(() => {
      const item = t.ids.next('kno');
      conn
        .prepare(
          `INSERT INTO knowledge_items(id,agent_id,kind,origin,name,location,status,added_at,updated_at)
 VALUES(?,?,'file','upload','note','local','indexed',0,0)`,
        )
        .run(item, agentId);
      const doc = conn
        .prepare(
          `INSERT INTO knowledge_docs(item_id,external_id,title,mime,size_bytes,content_hash,markdown_hash,status) VALUES(?,'ext','note','text/plain',1,'ch','md','indexed')`,
        )
        .run(item);
      const seq = Number(
        conn
          .prepare(
            `INSERT INTO knowledge_chunks(doc_id,item_id,agent_id,ord,heading_path,text,tokens,chunk_hash) VALUES(?,?,?,0,?,?,?,?)`,
          )
          .run(doc.lastInsertRowid, item, agentId, headingPath, text, tokens, hash).lastInsertRowid,
      );
      return { item, seq };
    });
  }
  return {
    t,
    conn,
    agentId,
    get e() {
      return service;
    },
    embed,
    permit,
    download,
    profile,
    applyDelta,
    deps,
    status,
    set,
    none,
    providerId,
    input,
    memory,
    chunk,
    async restart() {
      await service.close();
      service = createEmbeddings(deps);
      await service.start();
      await service.idle();
    },
  };
}
