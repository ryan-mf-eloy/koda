import Database from 'better-sqlite3';
import { expect, it, vi } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { vectorCorpora, vectorDefinition, vectorPartition, vectorTable } from '../../db';
import { desktopFixture, type Desktop } from './m4-fixture';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));

function retained(t: Desktop, agentId: string, otherId: string) {
  const id = 'ems_01JBHNY1CSTART3J29PZ4P6011';
  const unit = new Float32Array(384);
  unit[0] = 1;
  t.db
    .prepare(
      `insert into embedding_spaces(id,kind,model,model_revision,dimensions,recall_floor,
   vector_only_floor,state,created_at) values (?,'local','offline','1',384,0,0,'active',1)`,
    )
    .run(id);
  for (const corpus of vectorCorpora) {
    t.db.exec(vectorDefinition(corpus, id, 384, 'current'));
    const table = vectorTable(corpus, id);
    const insert = t.db.prepare(
      `insert into ${table}(${vectorPartition(corpus)},embedding) values (?,?)`,
    );
    insert.run(agentId, unit);
    insert.run(otherId, unit);
    insert.run(agentId, unit);
    if (corpus === 'memory') t.db.exec(`delete from ${table} where rowid=1`);
  }
  return id;
}

it('L02 §5.12 retains the exact quota in both corpora after restarting without sqlite-vec', async () => {
  const t = await desktop();
  const { agent: a } = await t.chat('North');
  const { agent: b } = await t.chat('South');
  const space = retained(t, a.id, b.id);
  const read = (id: typeof a.id) => t.client.agents.storage({ id, recount: true });
  const before = await read(a.id);
  expect(before.breakdown).toMatchObject({ memory: 384 * 4, knowledge: 2 * 384 * 4 });
  const native = Database.prototype.loadExtension;
  const load = vi.spyOn(Database.prototype, 'loadExtension').mockImplementation(function (
    this: Database.Database,
    path: string,
  ) {
    // The independent canary scan still checks every virtual table on its read connection.
    if (this.readonly) return native.call(this, path);
    throw new Error('missing optional extension');
  });
  try {
    await t.restart();
    expect(() => t.db.prepare('select vec_version()')).toThrow();
    expect((await read(a.id)).breakdown).toEqual(before.breakdown);
    expect((await read(b.id)).breakdown).toMatchObject({ memory: 384 * 4, knowledge: 384 * 4 });
    const name = vectorTable('knowledge', space);
    const previous = t.db
      .prepare(`select chunk_id from ${name}_rowids where rowid=1`)
      .pluck()
      .get();
    try {
      t.db.exec(`update ${name}_rowids set chunk_id=-1 where rowid=1`);
      await expect(read(a.id)).rejects.toMatchObject({ code: 'storage.dir_unavailable' });
      expect(
        t.db
          .prepare('select knowledge_bytes from agent_storage_usage where agent_id=?')
          .pluck()
          .get(a.id),
      ).toBe(before.breakdown.knowledge);
    } finally {
      t.db.prepare(`update ${name}_rowids set chunk_id=? where rowid=1`).run(previous);
    }
  } finally {
    load.mockRestore();
  }
});
