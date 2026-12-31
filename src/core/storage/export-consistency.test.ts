import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS, migratedTestDb, type MigratedTestDb } from '../db/testing';
import { inspectArchive } from './archive-inspect';
import { createWholeFile } from './whole-file';
import { runExport } from './export';
import { storageLayout } from './layout';
import { createKnownSchemas } from './schema-hash';

/** Review M1 #18: an archive's manifest describes the bytes the archive holds. */

let t: MigratedTestDb;
beforeEach(() => (t = migratedTestDb()));
afterEach(() => t.close());

describe('export consistency (L02 §5.10)', () => {
  it('L02 AC 13: a workspace file that changes while the export runs still yields an importable archive', async () => {
    const layout = storageLayout(t.dir);
    mkdirSync(layout.tmp, { recursive: true });
    const ws = join(t.dir, 'ws');
    const file = join(ws, 'agents', 'scout', 'AGENT.md');
    mkdirSync(join(ws, 'agents', 'scout'), { recursive: true });
    writeFileSync(file, '# before');
    const schemas = createKnownSchemas(MIGRATIONS, t.clock);
    const dest = join(t.dir, '..', `export-${t.ids.ulid()}.zip`);
    await runExport(
      {
        wholeFile: createWholeFile(t.db, undefined),
        clock: t.clock,
        ids: t.ids,
        layout,
        appVersion: '1.0.0',
        schemaHead: () => schemas.current(),
        extraExcludedTables: () => [],
        workspaceFolder: () => Promise.resolve(ws),
        blobs: { verify: () => Promise.resolve('ok') },
      },
      { dest, includeWorkspaceFiles: true },
      {
        setProgress(progress) {
          // The agent edits its file while the archive is being written.
          if (progress.phase === 'writing') writeFileSync(file, '# after, and longer');
        },
      },
    );
    const inspected = await inspectArchive({
      zipPath: dest,
      dir: join(layout.tmp, 'inspect'),
      freeBytes: undefined,
      schemas,
    });
    expect(inspected.manifest.entries.map((e) => e.path)).toContain(
      'workspace/agents/scout/AGENT.md',
    );
  });
});
