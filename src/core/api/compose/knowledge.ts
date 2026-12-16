import { join } from 'node:path';
import { createKnowledgeGit, httpsRepository } from '../../code';
import { o200kCount } from '../../context';
import { KodaError } from '../../kernel';
import { createKnowledge, type KnowledgeSources } from '../../knowledge';
import type { Embeddings } from '../../memory';
import { pinRepository, type GuardedFetch } from '../../provider-net';
import type { Storage } from '../../storage';
import { demuxAudio } from '../../uploads';
import { createLocalWorkspace } from '../../workspace';
import type { buildContent } from './content';
import type { M3Area } from './m3';
import type { mediaPolicy } from './media-policy';
import { cryptoRandom } from './runner-tools';
import type { Kernel } from './types';
import type { Secrets } from '../../secrets';
import { forgeHelper } from './m5-knowledge-helper';
import { knowledgeAccounts, type KnowledgeIntegrations } from './m5-knowledge';

interface Deps {
  integrations?: KnowledgeIntegrations;
  content: ReturnType<typeof buildContent>;
  guarded(): GuardedFetch;
  m3: M3Area;
  models: ReturnType<typeof mediaPolicy>;
  storage: Storage;
  secrets: Secrets;
}

export function linkReader(guarded: Deps['guarded']): KnowledgeSources['link'] {
  return async ({ url, signal, etag, lastModified }) => {
    const result = await guarded().fetch('knowledge-link', url, { etag, lastModified, signal });
    if (result.notModified) return { status: 304 };
    if (result.status !== 200) throw new KodaError('net.unreachable');
    const tag = result.headers.get('etag');
    const modified = result.headers.get('last-modified');
    return {
      status: 200,
      url: result.url,
      mime: result.contentType ?? '',
      bytes: result.body,
      ...(tag ? { etag: tag } : {}),
      ...(modified ? { lastModified: modified } : {}),
    };
  };
}

export function buildKnowledge(k: Kernel, d: Deps, embeddings: Embeddings) {
  const { db, ids, clock, logger, events, domainBus, meta, feed } = k;
  const { content, storage, secrets, m3 } = d;
  const { dataDir, media } = content.resources;
  const { accounting: quota, blobs, jobs, runner } = storage;
  const allowed = content.files.allowed;
  const workspace = createLocalWorkspace({
    guard: () => 'outside_scope',
    clock,
    token: () => ids.ulid(),
    trashDir: join(dataDir, 'trash'),
    spawner: m3.streamingSpawner,
    sandbox: 'unsandboxed',
  });
  const git = createKnowledgeGit({
    workspace,
    cacheRoot: join(dataDir, 'cache'),
    clock,
    ids,
    db,
    quota,
    allowed,
    env: {
      PATH: process.env.PATH ?? process.env.Path,
      WINDIR: process.env.WINDIR,
      SystemRoot: process.env.SystemRoot ?? process.env.SYSTEMROOT,
      PATHEXT: process.env.PATHEXT,
    },
    async authorize({ url, accountId, signal }) {
      signal.throwIfAborted();
      const endpoint = httpsRepository(url);
      const target = await pinRepository(endpoint, k.ports.network?.resolver);
      signal.throwIfAborted();
      if (accountId === undefined) return target;
      if (!d.integrations) throw new KodaError('integrations.account_expired');
      const credential = await forgeHelper(
        { ...d.integrations, db, clock, secrets },
        accountId,
        endpoint,
        signal,
      );
      return { ...target, credential };
    },
  });
  const knowledge = createKnowledge({
    db,
    ids,
    clock,
    logger,
    events,
    domainBus,
    meta,
    feed,
    jobs,
    runner,
    quota,
    blobs,
    embeddings,
    claims: content.uploads.claims,
    media,
    paths: secrets.paths,
    random: cryptoRandom,
    estimateTokens: o200kCount,
    redactor: secrets.redactor,
    taint: m3.guardrails.policy.taint,
    allowed,
    git,
    link: linkReader(d.guarded),
    ...knowledgeAccounts(k, secrets, d.integrations),
    ...d.models.knowledge,
    demux: (input) => demuxAudio(clock, input),
  });
  return { knowledge, pathsHeldOpen: (agentId: string) => git.pathsHeldOpen(agentId) };
}
