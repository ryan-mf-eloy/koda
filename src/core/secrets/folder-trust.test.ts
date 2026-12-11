import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KodaError } from '../kernel';
import { testKeyWrapper } from '../api/testing';
import { migratedTestDb, type MigratedTestDb } from '../db/testing';
import type { Secrets } from './create-secrets';
import { secretsHarness, type HarnessOptions } from './test-harness';

const P = 'local-desktop' as const;
const PASS = 'correct horse battery staple';

let t: MigratedTestDb;
let s: Secrets | undefined;
let scratch: string;
let home: string;
let project: string;

beforeEach(() => {
  t = migratedTestDb();
  scratch = mkdtempSync(join(tmpdir(), 'koda-trust-'));
  home = join(scratch, 'home');
  project = join(home, 'code', 'app');
  mkdirSync(join(project, '.claude', 'skills'), { recursive: true });
  writeFileSync(join(project, 'AGENTS.md'), '# rules');
  writeFileSync(join(project, '.mcp.json'), '{}');
});
afterEach(() => {
  s?.close();
  s = undefined;
  t.close();
  rmSync(scratch, { recursive: true, force: true });
});

function start(options: HarnessOptions = {}): Secrets {
  s = secretsHarness(t, { home, ...options });
  return s;
}

async function failure(call: Promise<unknown>): Promise<KodaError> {
  try {
    await call;
  } catch (error) {
    if (error instanceof KodaError) return error;
    throw error;
  }
  throw new Error('expected a KodaError');
}

describe('folder trust (L03 §4.3, §5.13)', () => {
  it('L03 AC 20: trusting /, ~ or the data dir fails folder.forbidden; a missing path fs.not_found', async () => {
    const m = start({ keyWrapper: testKeyWrapper() });
    await m.vault.ready();
    for (const path of ['/', home, `${home}/`, t.dir, join(t.dir, 'blobs')]) {
      mkdirSync(path, { recursive: true });
      expect((await failure(m.api.trustFolder({ path }, P))).code).toBe('folder.forbidden');
    }
    expect((await failure(m.api.trustFolder({ path: join(home, 'nope') }, P))).code).toBe(
      'fs.not_found',
    );
    expect(t.db.conn.prepare('select count(*) as n from trusted_folders').get()).toEqual({ n: 0 });
  });

  it('L03 AC 20: untrusting a project stops it being trusted at once', async () => {
    const m = start({ keyWrapper: testKeyWrapper() });
    await m.vault.ready();
    const out = await m.api.trustFolder({ path: `${project}/` }, P);
    expect(out.value.path).toBe(project);
    expect(out.value.configFiles.sort()).toEqual(['.claude/skills/', '.mcp.json', 'AGENTS.md']);
    expect(m.folders.isTrusted(join(project, 'src', 'index.ts'))).toBe(true);
    expect(m.folders.isTrusted(`${project}-other`)).toBe(false);
    const row = t.db.conn.prepare('select mac from trusted_folders').get();
    expect(row).toEqual({ mac: 'unsigned' }); // row MAC is M3 (R98)
    await m.api.untrustFolder({ path: project }, P);
    expect(m.folders.isTrusted(join(project, 'src', 'index.ts'))).toBe(false);
    expect((await m.api.listFolders()).items).toEqual([]);
  });

  it('L03 AC 20: isTrusted resolves .. and links before comparing (review M1 #13)', async () => {
    const m = start({ keyWrapper: testKeyWrapper() });
    await m.vault.ready();
    await m.api.trustFolder({ path: project }, P);
    const outside = join(scratch, 'outside');
    mkdirSync(join(outside, 'deep'), { recursive: true });
    symlinkSync(outside, join(project, 'link'));
    expect(m.folders.isTrusted(join(project, 'src', 'new-file.ts'))).toBe(true);
    expect(m.folders.isTrusted(`${project}/../../.ssh`)).toBe(false);
    expect(m.folders.isTrusted(`${project}/src/../../app-other/x`)).toBe(false);
    expect(m.folders.isTrusted(join(project, 'link'))).toBe(false);
    expect(m.folders.isTrusted(join(project, 'link', 'deep', 'not-yet'))).toBe(false);
    expect(m.folders.isTrusted(`${project}/link/../outside/deep`)).toBe(false);
    expect(m.folders.isTrusted(`${project}/missing/../link/deep`)).toBe(false);
    expect(m.folders.isTrusted('code/app/src')).toBe(false);
  });

  it('L03 AC 47: with a basic_text backend, folders.trust fails vault.unavailable', async () => {
    const m = start({
      keyWrapper: testKeyWrapper({ backend: 'basic_text', asyncAvailable: true }),
    });
    await m.vault.ready();
    expect((await failure(m.api.trustFolder({ path: project }, P))).code).toBe('vault.unavailable');
  });

  it('L03 AC 47: a fresh desktop vault (secure backend) trusts a folder right after boot', async () => {
    const m = start({ keyWrapper: testKeyWrapper() });
    const out = await m.api.trustFolder({ path: project }, P);
    expect(out.value.path).toBe(project);
  });

  it('trust needs an unlocked vault (vault.locked); untrust never fails on vault state', async () => {
    let m = start();
    await m.api.vaultSetup({ method: 'passphrase', passphrase: PASS }, P);
    await m.api.trustFolder({ path: project }, P);
    m.close();
    m = start();
    await m.vault.ready();
    expect((await failure(m.api.trustFolder({ path: home + '/code' }, P))).code).toBe(
      'vault.locked',
    );
    await m.api.untrustFolder({ path: project }, P);
    expect(m.folders.isTrusted(project)).toBe(false);
  });

  it('L03 AC 58: a client subscribed to vault sees folders.trust', async () => {
    const m = start({ keyWrapper: testKeyWrapper() });
    await m.vault.ready();
    const head = t.feed.head();
    await m.api.trustFolder({ path: project }, P);
    const topics = t.db.conn
      .prepare('select topic from change_feed where change_seq > ?')
      .all(head) as { topic: string }[];
    expect(topics.map((r) => r.topic)).toContain('vault');
  });
});
