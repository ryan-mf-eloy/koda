import { it, expect, vi } from 'vitest';
import { migratedTestDb } from '../db/testing';
import { testUpload } from './test-upload';
import { createBlobAccess } from './blobs';
import { accessible } from './test-message';

it('L14 AC 2 scans 100,000 blobs off the writer and rechecks differences before applying them', async () => {
  const t = migratedTestDb();
  const u = testUpload(t);
  try {
    t.db.write(({ conn }) =>
      conn.exec(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<100000)
    INSERT INTO blobs(id,size_bytes,mime,created_at)
       SELECT 'blb_'||printf('%064x',n),0,'text/plain',0 FROM seq;
    INSERT INTO uploads_pending(id,principal,name,declared_size,blob_id,expires_at,created_at)
       SELECT 'upl_'||printf('%026d',rowid),'local-desktop','receipt',0,id,9999999999999,0 FROM blobs;
    INSERT INTO blob_refs(blob_id,owner_kind,owner_id,created_at)
       SELECT blob_id,'upload',id,0 FROM uploads_pending WHERE rowid>2;`),
    );
    const service = createBlobAccess(u.deps, accessible);
    const prepare = vi.spyOn(t.db.conn, 'prepare');
    const write = t.db.writeBatches.bind(t.db);
    let interleaved = false;
    t.db.writeBatches = async (rows, fn, options) => {
      if (!interleaved && rows.length) {
        interleaved = true;
        t.db.write(({ conn }) => conn.prepare('DELETE FROM uploads_pending WHERE rowid=1').run());
      }
      return write(rows, fn, options);
    };
    await service.reconcile();
    expect(interleaved).toBe(true);
    expect(
      t.db.conn.prepare("SELECT count(*) FROM blob_refs WHERE owner_kind='upload'").pluck().get(),
    ).toBe(99999);
    expect(prepare.mock.calls.filter(([sql]) => sql.includes(' EXCEPT '))).toHaveLength(0);
  } finally {
    await u.close();
    t.close();
  }
}, 20000);
