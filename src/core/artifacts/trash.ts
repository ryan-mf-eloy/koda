import { dirname, join, relative, sep } from 'node:path';
import { rmdir } from 'node:fs/promises';
import { isId } from '@koda/contracts/ids';
import { KodaError } from '../kernel';
import { fingerprintOf } from '../workspace';
import type { ArtifactDeps } from './ports';
import type { ArtifactCatalog } from './catalog';
import { changed, type Row } from './rows';
import { atomicWrite, existing, removeFile, type Existing } from './io';
import { checkRegisteredFile, directories, forbidden, rootFor, withFile } from './paths';
import { purge, reserve, RETENTION_MS } from './versions';
import { tree } from './tree';

function trashPath(deps: ArtifactDeps, row: Row) {
  if (!isId('art', row.id)) forbidden();
  return join(deps.dataDir, 'trash', 'artifacts', row.id, 'content');
}

export function trash(deps: ArtifactDeps, app: ArtifactCatalog) {
  const { db } = app;
  async function discard(row: Row) {
    const path = trashPath(deps, row);
    const copy = await existing(deps, deps.dataDir, path);
    if (!copy) return;
    if (copy.hash !== row.content_hash) forbidden();
    await removeFile(deps, deps.dataDir, path, copy);
    const parent = dirname(dirname(path));
    await deps.files.withDirectory(deps.dataDir, parent, 'write', async (dir, check) => {
      if (dir.real !== parent) forbidden();
      await check();
      await rmdir(join(dir.ref, row.id));
    });
  }
  async function put(row: Row, root: string, expected: Existing, check: () => void) {
    if (deps.bridge) {
      check();
      await deps.bridge.trash(row.path);
      return;
    }
    const path = trashPath(deps, row);
    await directories(deps, deps.dataDir, ['trash', 'artifacts', row.id]);
    await withFile(
      deps,
      root,
      row.path,
      async (file) => {
        if ((await fingerprintOf(file.fh)) !== expected.hash) forbidden();
        await atomicWrite(deps, deps.dataDir, path, file);
      },
      'write',
    );
    check();
    await removeFile(deps, root, row.path, expected);
  }

  async function remove(row: Row, check: () => void) {
    if (row.state === 'deleted') return 0;
    let freed = 0;
    if (row.state === 'present') {
      const root = await rootFor(deps, row.agent_id, row);
      if (!(await tree(deps, root.path).allowed(row.path))) forbidden();
      await deps.accounting.ensureMeasured(row.agent_id);
      const current = await existing(deps, root.path, row.path);
      if (!current || current.hash !== row.content_hash)
        throw new KodaError('artifact.restore_conflict');
      checkRegisteredFile(deps, row, root, current.stat);
      await put(row, root.path, current, check);
      freed = current.stat.size;
    }
    const now = deps.clock.now();
    const next: Row = {
      ...row,
      state: 'deleted',
      updated_at: now,
      state_changed_at: now,
      pending_version_until: null,
    };
    deps.db.write((tx) => {
      db.save(next);
      if (freed && row.registered_root === deps.agents.output(row.agent_id))
        deps.accounting.applyDelta(tx, row.agent_id, { artifacts: -freed });
      changed(deps, tx, next, { reason: 'user' });
    });
    return freed;
  }
  async function copyTrash(row: Row, root: string) {
    const path = trashPath(deps, row);
    const fallback = await existing(deps, deps.dataDir, path);
    if (!fallback || fallback.hash !== row.content_hash)
      throw new KodaError('artifact.no_version_copy');
    await withFile(deps, deps.dataDir, path, (file) => atomicWrite(deps, root, row.path, file));
  }

  function restoreSource(row: Row, number?: number) {
    const undo = number === undefined;
    if (
      undo &&
      (row.state === 'present' || row.state_changed_at <= deps.clock.now() - RETENTION_MS)
    )
      throw new KodaError('artifact.restore_conflict');
    const version = db.version(row, number);
    if (!undo && !version.blob_id) throw new KodaError('artifact.no_version_copy');
    return version;
  }
  async function restore(row: Row, check: () => void, number?: number) {
    const version = restoreSource(row, number);
    const root = await rootFor(deps, row.agent_id, row);
    if (!(await tree(deps, root.path).allowed(row.path))) forbidden();
    const current = await existing(deps, root.path, row.path);
    if (current && current.hash !== row.content_hash)
      throw new KodaError('artifact.restore_conflict');
    await deps.accounting.ensureMeasured(row.agent_id);
    if (current) checkRegisteredFile(deps, row, root, current.stat);
    const growth = version.size_bytes - (current?.stat.size ?? 0);
    const lease = reserve(deps, row.agent_id, Math.max(0, growth));
    try {
      const parent = relative(root.path, dirname(row.path));
      check();
      if (parent) await directories(deps, root.path, parent.split(sep));
      if (version.blob_id) {
        const bytes = await deps.readBlob(version.blob_id, version.size_bytes);
        check();
        await atomicWrite(deps, root.path, row.path, bytes, current);
      } else if (!current) await copyTrash(row, root.path);
      const restored = await app.tracked.required({
        root,
        input: { agentId: row.agent_id, path: row.path, author: 'user' },
        previous: row,
        liveDelta: root.path === deps.agents.output(row.agent_id) ? growth : 0,
        restore: true,
        check,
      });
      if (row.state === 'deleted') await discard(row);
      return restored;
    } finally {
      lease.release();
    }
  }

  async function retain() {
    const before = deps.clock.now() - RETENTION_MS;
    const stale = deps.db.conn
      .prepare("select id,agent_id from artifacts where state!='present' and state_changed_at<=?")
      .all(before) as Pick<Row, 'id' | 'agent_id'>[];
    for (const item of stale)
      await app.lock(item.agent_id, async () => {
        const row = db.optional(item.id);
        if (!row || row.state === 'present' || row.state_changed_at > before) return;
        if (row.state === 'deleted') await discard(row);
        deps.db.write((tx) => purge(deps, db, tx, row, 'purged'));
      });
  }
  return { remove, restore, retain, discard };
}
