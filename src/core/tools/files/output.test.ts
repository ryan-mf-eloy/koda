import { createHash } from 'node:crypto';
import {
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createArtifacts, type ArtifactRootProof, type ArtifactsModule } from '../../artifacts';
import { openVerified, recheckDir, rootsGuard, withDir } from '../../workspace';
import { createKernelMeta, createEventStore } from '../../db';
import { migratedTestDb, MIGRATIONS, type MigratedTestDb } from '../../db/testing';
import { createDomainBus, KodaError, seededRandom } from '../../kernel';
import { tempDir } from '../../kernel/testing';
import { createKeyedMutex, createStorage, type Storage } from '../../storage';
import { toolHarness, type ToolHarness } from '../testing/harness';
import { createReadLedger, fileTools } from './catalogue';

const limit = 100 * 1024 * 1024;
let t: MigratedTestDb, h: ToolHarness, disk: Storage;
let output: string | null;
let workspace: ReturnType<typeof tempDir>;
let catalog: ArtifactsModule;
const register = vi.fn<ArtifactsModule['register']>();
const scan = vi.fn<ArtifactsModule['scan']>();
let workspaceLimit = 2 ** 30;
function makeCatalog() {
  const proof = (value: ArtifactRootProof) =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const env = (root: string) => ({
    platform: process.platform,
    procRoot: '/proc',
    guard: rootsGuard({ writeRoots: [root], readRoots: [], denylist: [] }),
  });
  const unavailable = async (): Promise<never> => {
    throw new KodaError('core.no_host');
  };
  return createArtifacts({
    ...t,
    dataDir: t.dir,
    blobs: disk.blobs,
    accounting: disk.accounting,
    events: h.events,
    domainBus: createDomainBus(),
    mutex: createKeyedMutex(),
    agents: {
      ids: () => [h.agentId],
      output: () => output ?? undefined,
      name: () => 'Ada',
      assertAccess() {},
    },
    authority: { issue: proof, accepts: (p, tag) => proof(p) === tag },
    files: {
      review: () => 'allow',
      openFile: (root, path, access) => openVerified(env(root), path, access, constants.O_RDONLY),
      withDirectory(root, path, access, fn) {
        const conf = env(root);
        return withDir(conf, path, access, (dir) => fn(dir, () => recheckDir(conf, dir, access)));
      },
    },
    taint: { tainted: () => false, markFile() {} },
    media: {
      officeType: () => undefined,
      officeMime: () => undefined,
      probe: async () => ({ mime: 'text/plain', flags: {} }),
    },
    bridge: null,
    download: unavailable,
    readBlob: unavailable,
    imageUrl: (id) => 'koda-blob://' + id,
    watch: () => () => {},
  });
}
beforeEach(() => {
  t = migratedTestDb();
  workspace = tempDir();
  h = toolHarness({ ...t, dir: workspace.path });
  output = join(h.scopes.root, 'out');
  mkdirSync(output);
  const meta = createKernelMeta(t);
  t.db.write((tx) => meta.set(tx, 'instance.id', t.ids.ulid()));
  disk = createStorage({
    ...t,
    meta,
    events: createEventStore(t),
    domainBus: createDomainBus(),
    random: seededRandom(5),
    randomToken: () => t.ids.ulid(),
    appVersion: 'test',
    dataDir: t.dir,
    osTmpDir: workspace.path,
    migrations: MIGRATIONS,
    bridge: {
      call: async () => {
        throw new KodaError('core.no_host');
      },
    },
    restart: { request() {} },
    freeDiskBytes: () => undefined,
    settings: {
      workspaceFolder: async () => workspace.path,
      workspaceFolderSync: () => workspace.path,
      backupAuto: () => false,
      backupKeep: () => 1,
      workspaceLimitBytes: () => workspaceLimit,
    },
    vectorBytes: () => ({ memory: 0, knowledge: 0 }),
    agentFolders: () => ({ outputDir: output ?? '', restrictToOutputDir: true, extraDirs: [] }),
  });
  catalog = makeCatalog();
  workspaceLimit = 2 ** 30;
  register.mockReset().mockResolvedValue(null);
  scan.mockReset().mockResolvedValue({ added: 0, changed: 0, missing: 0 });
  const owner = {
    db: t.db,
    accounting: disk.accounting,
    artifacts: { register, scan },
    outputDir: () => output,
  };
  const files = {
    ledger: createReadLedger(),
    results: h.results,
    taint: h.taint.taint,
    output: () => owner,
  };
  for (const spec of fileTools(files)) h.registry.register(spec);
  h.registry.sync();
});
afterEach(async () => {
  await catalog.stop();
  disk.stop();
  await disk.runner.stop();
  t.close();
  workspace.cleanup();
});
const call = (name: string, args: unknown) =>
  h.pipeline.run(h.call(name, args), new AbortController().signal);
const used = () => disk.accounting.summary(h.agentId).usedBytes;
function restrict() {
  t.db.write((tx) => {
    tx.conn.prepare('update agents set storage_limit_bytes=? where id=?').run(limit, h.agentId);
    disk.accounting.onLimitChanged(tx, h.agentId);
  });
}
it('L08 AC 27: actual storage admits creation and an overwrite, refuses excess growth before mutation', async () => {
  restrict();
  const filler = join(output!, 'occupied');
  writeFileSync(filler, '');
  truncateSync(filler, limit - 6);
  const path = 'out/log.md';
  expect(await call('write_file', { path, content: 'á' })).toMatchObject({ status: 'done' });
  expect(register).toHaveBeenCalledWith({
    path: join(output!, 'log.md'),
    agentId: h.agentId,
    author: 'agent',
    runId: h.runId,
    conversationId: h.conversationId,
    conversationLabel: 'Ada',
    external: false,
  });
  expect(used()).toBe(limit - 4);
  expect((await call('write_file', { path, content: 'ábcde' })).status).toBe('done');
  expect(used()).toBe(limit);
  expect((await call('write_file', { path, content: 'ábcdef' })).errorCode).toBe(
    'guardrail.storage_full',
  );
  expect((await call('write_file', { path: 'out/another.txt', content: 'a' })).errorCode).toBe(
    'guardrail.storage_full',
  );
  expect(readFileSync(join(output!, 'log.md'), 'utf8')).toBe('ábcde');
  expect(existsSync(join(output!, 'another.txt'))).toBe(false);
  expect(register).toHaveBeenCalledTimes(2);
});
it('L08 AC 27: edits, moves and trash charge only live output bytes', async () => {
  expect((await call('write_file', { path: 'tmp.md', content: 'payload' })).status).toBe('done');
  expect(register).not.toHaveBeenCalled();
  expect(await call('move_path', { from: 'tmp.md', to: 'out/card.md' })).toMatchObject({
    status: 'done',
  });
  expect(used()).toBe(7);
  expect(
    (
      await call('edit_file', {
        path: 'out/card.md',
        edits: [{ old_string: 'payload', new_string: 'card' }],
      })
    ).status,
  ).toBe('done');
  expect(used()).toBe(4);
  expect((await call('delete_path', { path: 'out/card.md' })).status).toBe('done');
  expect(used()).toBe(0);
  expect(register).toHaveBeenCalledTimes(2);
});
it('L08 AC 27: registration recounts an exact-limit write once and a retained version only when it fits', async () => {
  register.mockImplementation(catalog.register);
  restrict();
  const filler = join(output!, 'occupied');
  writeFileSync(filler, '');
  truncateSync(filler, limit - 6);
  const path = 'out/report.md';
  expect((await call('write_file', { path, content: 'abcdef' })).status).toBe('done');
  expect(used()).toBe(limit);
  const items = () =>
    catalog.forRun(h.agentId, {
      runId: h.runId,
      conversationId: h.conversationId,
      external: false,
    });
  expect(items()).toMatchObject([
    { path: join(output!, 'report.md'), sizeBytes: 6, currentVersion: 1 },
  ]);
  expect((await call('write_file', { path, content: 'two' })).status).toBe('done');
  expect(items()).toMatchObject([{ sizeBytes: 3, currentVersion: 2 }]);
  expect(used()).toBe(limit);
  await disk.accounting.recount(h.agentId);
  expect(used()).toBe(limit);
});
it('L08 AC 27: a directory crossing the output boundary includes hidden files and updates the scan', async () => {
  const dir = join(h.scopes.root, 'dir');
  mkdirSync(dir);
  writeFileSync(join(dir, '.hidden'), 'abc');
  writeFileSync(join(dir, 'b'), 'de');
  expect((await call('move_path', { from: 'dir', to: 'out/dir' })).status).toBe('done');
  expect(used()).toBe(5);
  expect(scan).toHaveBeenCalledTimes(1);
  expect((await call('move_path', { from: 'out/dir', to: 'dir' })).status).toBe('done');
  expect(used()).toBe(0);
  expect(scan).toHaveBeenCalledTimes(2);
});
it('L08 AC 27: a full workspace returns the agent lease and refuses content before touching disk', async () => {
  workspaceLimit = 1;
  expect((await call('write_file', { path: 'out/deny', content: 'ab' })).errorCode).toBe(
    'guardrail.storage_full',
  );
  expect(register).not.toHaveBeenCalled();
  expect(existsSync(join(output!, 'deny'))).toBe(false);
  expect(used()).toBe(0);
  await disk.accounting.recount(h.agentId);
});
it('L08 AC 27: a revoked output grant cannot be used after measurement', async () => {
  const measure = disk.accounting.ensureMeasured;
  vi.spyOn(disk.accounting, 'ensureMeasured').mockImplementationOnce(async (id) => {
    await measure(id);
    output = null;
  });
  expect((await call('write_file', { path: 'out/deny', content: 'a' })).errorCode).toBe(
    'guardrail.denied',
  );
  expect(register).not.toHaveBeenCalled();
  expect(existsSync(join(h.scopes.root, 'out/deny'))).toBe(false);
});
it('L08 AC 27: external instructions use only their own conversation directory', async () => {
  t.db.conn.prepare("update runs set instruction_source='external' where id=?").run(h.runId);
  expect((await call('write_file', { path: 'out/deny', content: 'a' })).errorCode).toBe(
    'guardrail.denied',
  );
  expect(existsSync(join(output!, 'deny'))).toBe(false);
  const path = 'out/external/' + h.conversationId + '/report.md';
  expect((await call('write_file', { path, content: 'a', create_dirs: true })).status).toBe('done');
  expect(register).toHaveBeenCalledWith(
    expect.objectContaining({ external: true, path: join(h.scopes.root, path) }),
  );
  expect(used()).toBe(1);
});
