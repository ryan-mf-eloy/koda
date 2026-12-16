import { tempDir } from '../kernel/testing';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import {
  mkdir,
  open,
  realpath,
  stat,
  readFile,
  link,
  symlink,
  rename,
  writeFile,
  unlink,
} from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createEventStore, createKernelMeta } from '../db';
import { migratedTestDb, MIGRATIONS, seedSession } from '../db/testing';
import { createDomainBus, KodaError, seededRandom } from '../kernel';
import { createStorage, createKeyedMutex } from '../storage';
import { createSearch } from '../search';
import { isWithin } from '../workspace';
import type { ArtifactDeps, ArtifactFiles, ArtifactRootProof } from './ports';
import { catalog } from './catalog';

const local = { principal: 'local-desktop', clientId: 'desktop' } as const;

function checked(path: string, root: string) {
  if (path !== root && !isWithin(path, root)) throw new KodaError('artifact.path_forbidden');
}

async function fixture(override: Partial<ArtifactDeps> = {}) {
  const t = migratedTestDb();
  const { agentId, conversationId, sessionId } = seedSession(t.db, t.ids);
  const outside = tempDir();
  const root = join(outside.path, 'output');
  await mkdir(root);
  const location = { current: root };
  const meta = createKernelMeta(t);
  const events = createEventStore(t);
  const domainBus = createDomainBus();
  t.db.write((tx) => meta.set(tx, 'instance.id', t.ids.ulid()));
  const storage = createStorage({
    ...t,
    events,
    meta,
    domainBus,
    dataDir: t.dir,
    osTmpDir: t.dir,
    appVersion: 'test',
    migrations: MIGRATIONS,
    random: seededRandom(23),
    randomToken: () => t.ids.ulid(),
    freeDiskBytes: () => 10_000_000_000,
    bridge: {
      call: async () => {
        throw new Error();
      },
    },
    settings: { backupAuto: () => false, backupKeep: () => 1, workspaceFolder: async () => t.dir },
    restart: { request() {} },
    agentFolders: () => ({ outputDir: location.current, extraDirs: [], restrictToOutputDir: true }),
    pathsHeldOpen: () => [],
  });
  storage.boot({ uncleanShutdown: false, safeMode: true });
  const files: ArtifactFiles = {
    async openFile(root, path) {
      const real = await realpath(path);
      checked(real, root);
      const fh = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      return { fh, real, stat: await fh.stat(), ref: real };
    },
    async withDirectory(root, path, _access, run) {
      const real = await realpath(path);
      checked(real, root);
      return run({ real, ref: real, stat: await stat(real) }, async () => {
        if ((await realpath(path)) !== real) throw new KodaError('artifact.path_forbidden');
      });
    },
    review: () => 'allow',
  };
  const sign = (proof: ArtifactRootProof) =>
    createHash('sha256').update(JSON.stringify(proof)).digest('hex');
  const markFile = vi.fn();
  const deps: ArtifactDeps = {
    ...t,
    domainBus,
    events,
    dataDir: t.dir,
    blobs: storage.blobs,
    accounting: storage.accounting,
    agents: {
      ids: () => [agentId],
      output: () => location.current,
      name: () => 'Ada',
      assertAccess() {},
    },
    authority: { issue: sign, accepts: (proof, tag) => sign(proof) === tag },
    files,
    bridge: null,
    mutex: createKeyedMutex(),
    taint: { tainted: () => false, markFile },
    media: {
      probe: async (header, name) => {
        const mime = name.endsWith('.pdf')
          ? 'application/pdf'
          : name.endsWith('.svg')
            ? 'image/svg+xml'
            : name.endsWith('.html')
              ? 'text/html'
              : name.endsWith('.png')
                ? 'image/png'
                : 'text/plain';
        return {
          mime,
          flags: { executable: Buffer.from(header).subarray(0, 2).toString() === '#!' },
        };
      },
    },
    readBlob: async (id, limit) => {
      const info = storage.blobs.resolve(id);
      if (!info || info.size > limit || (await storage.blobs.verify(id)) !== 'ok')
        throw new KodaError('blob.not_found');
      return readFile(info.path);
    },
    imageUrl: (id) => 'koda-blob://' + id + '?derivative=display-image',
    watch: () => () => {},
    ...override,
  };
  const artifacts = catalog(deps);
  const search = createSearch({
    ...t,
    meta,
    onFeedAppended: (fn) => t.bus.on('feed.appended', fn),
  });
  search.register(artifacts.db.search);
  search.start();
  const service = {
    get: ({ id }: { id: string }, _caller: typeof local) =>
      artifacts.db.detail(artifacts.db.get(id)),
    list: ({ agentId, limit }: { agentId: string; limit: number }, _caller: typeof local) =>
      artifacts.db.list({ agentId: agentId as `agt_${string}`, limit }),
    track: async ({ agentId, path }: { agentId: string; path: string }, caller: typeof local) => ({
      value: await artifacts.track(agentId, path, caller.principal),
    }),
  };
  const get = (id: string) => service.get({ id }, local);
  const list = () => service.list({ agentId, limit: 100 }, local);
  const create = (path: string, content: string | Uint8Array) =>
    artifacts.create({ agentId, path, content, conversationId });
  return {
    ...t,
    root,
    location,
    agentId,
    conversationId,
    sessionId,
    storage,
    artifacts,
    search,
    deps,
    service,
    get,
    list,
    create,
    async finish() {
      await artifacts.worker.close();
      search.stop();
      storage.stop();
      t.close();
      outside.cleanup();
    },
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

let t: Fixture;
beforeEach(async () => {
  t = await fixture();
});
afterEach(async () => {
  await t.finish();
});

it('L14 AC 10: create_artifact prefers a task, corrects type and stores every explicit call', async () => {
  const task = { id: 'task-id', label: 'KODA-8' };
  const first = await t.artifacts.create({
    agentId: t.agentId,
    path: 'notes.md',
    title: 'Notes',
    type: 'chart',
    content: 'Plan A',
    conversationId: t.conversationId,
    task,
    summary: 'Launch',
  });
  const second = await t.create('notes.md', 'Plan B');
  expect(await t.get(second.id)).toMatchObject({
    id: first.id,
    type: 'markdown',
    currentVersion: 2,
    origin: { kind: 'task', ...task },
    versions: [
      { version: 2, author: 'agent' },
      { version: 1, author: 'agent' },
    ],
  });
  const other = await t.create('report.md', 'Quarterly');
  expect(other.origin).toMatchObject({ kind: 'conversation', id: t.conversationId });
  expect(await readFile(other.path, 'utf8')).toBe('Quarterly');
});

it('L14 AC 19: prunes 10000 ignored leaves before stat and limits discovery to two directories', async () => {
  const ignored = join(t.root, 'node_modules');
  await mkdir(ignored);
  await Promise.all(
    Array.from({ length: 100 }, (_, i) => async () => {
      for (let n = 0; n < 100; n++) await writeFile(join(ignored, `${i}-${n}.js`), 'ignored');
    }).map((run) => run()),
  );
  await writeFile(join(t.root, '.gitignore'), 'ignored/\n');
  for (const name of ['dist', 'ignored', 'deep/one/two', 'docs']) {
    const dir = join(t.root, name);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'skip.md'), 'ignored');
  }
  await writeFile(join(t.root, 'docs', '.kodaignore'), 'skip.md\n');
  await writeFile(join(t.root, '~$cache.md'), 'temp');
  const opened = vi.spyOn(t.deps.files, 'openFile');
  expect(await t.artifacts.scan(t.agentId)).toMatchObject({ added: 0 });
  expect(opened.mock.calls.some(([, path]) => path.startsWith(ignored))).toBe(false);
  const explicit = await t.create('a/b/c/d/plan.md', 'Quarterly plan');
  expect(explicit).toMatchObject({ type: 'markdown' });
  const tracked = await t.service.track(
    { agentId: t.agentId, path: join(t.root, 'deep/one/two/skip.md') },
    local,
  );
  expect(tracked.value).toMatchObject({ type: 'markdown' });
  await t.artifacts.scan(t.agentId);
  expect((await t.list()).items).toHaveLength(2);
}, 30000);

it('refuses symlink, hardlink, hidden and quarantined sources and symlinked intermediate destinations', async () => {
  const privateFile = join(t.dir, 'private.md');
  await writeFile(privateFile, 'outside');
  await link(privateFile, join(t.root, 'linked.md'));
  await symlink(t.dir, join(t.root, 'alias'), 'junction');
  await writeFile(join(t.root, '.draft.md'), 'hidden');
  await writeFile(join(t.root, 'AGENTS.md'), 'unapproved');
  t.deps.files.review = (path) => (path.endsWith('AGENTS.md') ? 'deny' : 'allow');
  expect(await t.artifacts.scan(t.agentId)).toMatchObject({ added: 0 });
  for (const path of ['linked.md', 'alias/private.md', '../private.md', '.draft.md', 'AGENTS.md']) {
    await expect(t.service.track({ agentId: t.agentId, path }, local)).rejects.toMatchObject({
      code: 'artifact.path_forbidden',
    });
  }
  await expect(t.create('alias/output.md', 'bad')).rejects.toMatchObject({
    code: 'artifact.path_forbidden',
  });
  await expect(stat(join(t.dir, 'output.md'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('L14 AC 12: preserves a moved file, marks an absence and reattaches from its content', async () => {
  const artifact = await t.create('plan.md', 'same bytes');
  const other = join(t.root, 'sub', 'new.md');
  await mkdir(join(t.root, 'sub'));
  await rename(artifact.path, other);
  await t.artifacts.scan(t.agentId);
  expect(await t.get(artifact.id)).toMatchObject({
    path: other,
    currentVersion: 1,
    state: 'present',
  });
  await rename(other, join(t.dir, 'away'));
  expect(await t.artifacts.scan(t.agentId)).toMatchObject({ missing: 1 });
  expect(await t.get(artifact.id)).toMatchObject({ state: 'missing' });
  t.clock.advance(10 * 60_000);
  await writeFile(artifact.path, 'same bytes');
  await t.artifacts.scan(t.agentId);
  expect(await t.get(artifact.id)).toMatchObject({ state: 'present', currentVersion: 1 });
});

it('L14 AC 33: ignores a reused identity outside the move window', async () => {
  const first = await t.create('one.md', 'initial text');
  await unlink(first.path);
  await t.artifacts.scan(t.agentId);
  t.clock.advance(600_000);
  const path = join(t.root, 'two.md');
  await writeFile(path, 'different');
  const file = await stat(path);
  t.db.write(({ conn }) =>
    conn
      .prepare('update artifacts set file_key=? where id=?')
      .run(`${file.dev}:${file.ino}`, first.id),
  );
  expect(await t.artifacts.scan(t.agentId)).toMatchObject({ added: 1 });
  expect(await t.get(first.id)).toMatchObject({
    state: 'missing',
    currentVersion: 1,
    origin: first.origin,
  });
  expect((await t.list()).items[0]?.id).not.toBe(first.id);
});

it('L14 AC 28: confines an external run and its copies to one conversation', async () => {
  const owner = await t.create('owner.md', 'owner');
  const run = {
    agentId: t.agentId,
    runId: t.ids.next('run'),
    conversationId: t.conversationId,
    external: true,
  };
  const external = await t.artifacts.create({ ...run, path: 'reply.md', content: 'hello' });
  expect(external).toMatchObject({
    path: join(t.root, 'external', t.conversationId, 'reply.md'),
    origin: { kind: 'conversation', id: t.conversationId },
  });
  await expect(
    t.artifacts.create({ ...run, path: 'other.md', fromPath: owner.path }),
  ).rejects.toMatchObject({ code: 'artifact.path_forbidden' });
  await writeFile(join(t.root, 'external', t.conversationId, 'placed.md'), 'hello again');
  await t.artifacts.scan(t.agentId);
  expect((await t.list()).items.find((item) => item.title === 'placed.md')?.origin).toBeUndefined();
  expect(t.artifacts.forRun(t.agentId, run).map((item) => item.id)).toEqual([external.id]);
});

it('L14 AC 34: only a tainted CLI run marks the digest and run id in the registration pass', async () => {
  const runId = t.ids.next('run');
  const mark = vi.fn();
  t.deps.taint = { tainted: (id) => id === runId, markFile: mark };
  const path = join(t.root, 'notes.md');
  await writeFile(path, 'CLI notes');
  await t.artifacts.scan(t.agentId, { runId, conversationId: t.conversationId });
  expect(mark).toHaveBeenCalledWith(
    path,
    createHash('sha256').update('CLI notes').digest('hex'),
    runId,
  );
  expect(t.db.conn.prepare('select run_id from artifacts where path=?').pluck().get(path)).toBe(
    runId,
  );
  await writeFile(join(t.root, 'clean.md'), 'clean');
  await t.artifacts.scan(t.agentId, { runId: t.ids.next('run') });
  expect(mark).toHaveBeenCalledTimes(1);
});

it('L14 AC 17: refuses before writing when the workspace or agent is full', async () => {
  vi.spyOn(t.deps.accounting, 'reserveWorkspace').mockImplementationOnce(() => {
    throw new KodaError('storage.workspace_full');
  });
  await expect(t.create('notes.md', 'changes')).rejects.toMatchObject({
    code: 'storage.workspace_full',
  });
  vi.spyOn(t.deps.accounting, 'reserve').mockImplementationOnce(() => {
    throw new KodaError('storage.quota_exceeded');
  });
  await expect(t.create('notes.md', 'changes')).rejects.toMatchObject({
    code: 'storage.quota_exceeded',
  });
  await expect(stat(join(t.root, 'notes.md'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('L14 AC 20: untracks the oldest row at 5001 without deleting the corresponding file', async () => {
  const first = await t.create('old.md', 'old');
  const version = (await t.get(first.id)).versions[0];
  t.clock.advance(200);
  t.db.write(({ conn }) => {
    const insert =
      conn.prepare(`insert into artifacts(id,agent_id,title,path,type,kind,source,extension,size_bytes,content_hash,mtime_ms,state_changed_at,created_at,updated_at)
 values(?,?,?,?,'markdown','document','plain','md',0,?,0,0,0,?)`);
    for (let i = 0; i < 4999; i++)
      insert.run(
        t.ids.next('art'),
        t.agentId,
        'x.md',
        join(t.root, i + 'x.md'),
        'a'.repeat(64),
        t.clock.now(),
      );
  });
  await t.create('new.md', 'new');
  expect(t.db.conn.prepare('select count(*) from artifacts').pluck().get()).toBe(5000);
  expect(t.db.conn.prepare('select 1 from artifacts where id=?').get(first.id)).toBeUndefined();
  expect(t.storage.blobs.info(version?.blobId ?? '')?.refs).toBe(0);
  expect(await stat(first.path)).toMatchObject({ size: 3 });
  expect(
    t.db.conn
      .prepare(
        "select json_extract(payload,'$.reason') from events where name='artifact.deleted' and entity_id=?",
      )
      .pluck()
      .get(first.id),
  ).toBe('untracked');
});

it('L02 AC 37: drops only the last pruned version ref immediately and keeps v1', async () => {
  const first = await t.create('out.txt', 'base');
  await t.create('out.txt', 'prior');
  const pruned = (await t.get(first.id)).versions[0]?.blobId;
  if (!pruned) throw new Error();
  const path = t.storage.blobs.pathOf(pruned);
  for (let i = 3; i <= 21; i++) await t.create('out.txt', 'change ' + i);
  const { versions } = await t.get(first.id);
  expect(versions).toHaveLength(20);
  expect(versions.at(-1)?.version).toBe(1);
  expect(versions.some((v) => v.version === 2)).toBe(false);
  expect(t.storage.blobs.info(pruned)).toBeUndefined();
  await expect(stat(path)).rejects.toMatchObject({ code: 'ENOENT' });
  const retained = versions.find((v) => v.version === 3)?.blobId;
  if (!retained) throw new Error();
  const owner = { kind: 'upload', id: t.ids.next('upl') } as const;
  t.db.write((tx) => t.storage.blobs.addRef(tx, retained, owner));
  await t.create('out.txt', 'change 22');
  expect(t.storage.blobs.info(retained)?.refs).toBe(1);
  t.db.write((tx) => t.storage.blobs.removeRef(tx, retained, owner));
  expect(t.storage.blobs.info(retained)?.refs).toBe(0);
});

it('L14 AC 32: coalesces 600 one-second rewrites, finalizes the last digest and omits copies over quota', async () => {
  const file = await t.create('edit.txt', 'baseline');
  const bytes = Buffer.alloc(1_000_000, 65);
  for (let i = 0; i < 600; i++) {
    t.clock.advance(1000);
    bytes.write(i.toString().padStart(4, '0'));
    await writeFile(file.path, bytes);
    await t.artifacts.scan(t.agentId);
  }
  expect((await t.get(file.id)).versions.length).toBeLessThanOrEqual(11);
  // Let the last partially filled window close, even when this test drives only manual scans.
  t.clock.advance(60_000);
  await t.artifacts.scan(t.agentId);
  const { versions, currentVersion } = await t.get(file.id);
  expect(currentVersion).toBeLessThanOrEqual(11);
  expect(currentVersion).toBeGreaterThan(1);
  expect(versions[0]).toMatchObject({ author: 'external' });
  expect(t.db.conn.prepare('select count(*) from blobs').pluck().get()).toBeLessThanOrEqual(11);
  expect((await t.deps.readBlob(versions[0]?.blobId ?? '', 1_000_000)).equals(bytes)).toBe(true);
  const next = await t.create('edit.txt', 'first');
  expect((await t.create('edit.txt', 'second')).currentVersion).toBe(next.currentVersion + 1);
  await writeFile(file.path, 'extra bytes outside the quota');
  vi.spyOn(t.deps.accounting, 'reserve').mockImplementation(() => {
    throw new KodaError('storage.quota_exceeded');
  });
  await t.artifacts.scan(t.agentId);
  expect((await t.get(file.id)).versions[0]?.blobId).toBeNull();
}, 45000);
