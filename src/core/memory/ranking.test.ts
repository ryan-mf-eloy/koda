import { join } from 'node:path';
import Database from 'better-sqlite3';
import { load } from 'sqlite-vec';
import { afterEach, expect, it } from 'vitest';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { rank, type RankRequest } from './ranking';
import { createTables, normalize, table, vectorAvailable } from './vector-tables';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) fn();
});

function direction(cosine: number) {
  const v = new Float32Array(128);
  v[0] = cosine;
  v[1] = Math.sqrt(1 - cosine ** 2);
  return v;
}
function fixture() {
  const t = migratedTestDb();
  cleanups.push(t.close);
  const { conn } = t.db;
  if (!vectorAvailable(conn)) load(conn);
  const id = t.ids.next('ems');
  const { agentId } = seedToolRun(t);
  const other = seedToolRun(t).agentId;
  t.db.write(() => createTables(conn, id, 128));
  const input: RankRequest = {
    corpus: 'memory',
    mode: 'auto',
    agentId,
    query: 'trabalho',
    includeWorkspace: true,
    limit: 5,
    vector: { id, embedding: direction(1), floor: 0.35, isolated: 0.5 },
  };
  function add(text: string, score: number, agent: string | null = agentId, pinned = 0) {
    return t.db.write(() => {
      const key = t.ids.next('mem');
      const seq = Number(
        conn
          .prepare(
            `insert into memories (id,scope,agent_id,kind,title,content,source,pinned,status,content_hash,created_at,updated_at)
 values(?,?,?,'fact','title',?,'user',?,'active',?,0,(select count(*) from memories))`,
          )
          .run(key, agent ? 'agent' : 'workspace', agent, text, pinned, key.padEnd(64, '0'))
          .lastInsertRowid,
      );
      conn
        .prepare(
          `insert into ${table('memory', id)}(rowid,agent_key,embedding) values(cast(? as integer),?,?)`,
        )
        .run(seq, agent ?? 'ws', direction(score));
      return seq;
    });
  }
  return { t, conn, input, other, add };
}

it('L11 AC 8: fuses independent ranks and admits cross-language matches at the higher floor', () => {
  const { conn, input, add, other } = fixture();
  for (let i = 0; i < 51; i++) add('trabalho', 1, other);
  const both = add('trabalho', 0.38);
  const high = add('work', 0.55, null);
  const low = add('work', 0.45);
  const lexical = add('trabalho', 0.3);
  const pin = add('trabalho', 1, undefined, 1);
  const hits = rank(conn, input);
  expect(hits.map((h) => [h.seq, h.score])).toEqual([
    [both, 1 / 62 + 1 / 63],
    [high, 1 / 61],
  ]);
  const search = rank(conn, { ...input, mode: 'search' });
  expect(search.map((hit) => hit.seq)).toEqual([pin, both, lexical, high, low]);
  expect(rank(conn, { ...input, vector: undefined, query: 'the para NÃO we do' })).toEqual([]);
  expect(
    rank(conn, { ...input, vector: undefined, query: '"trabalho" OR -xyz' }).map((h) => h.seq),
  ).toEqual([lexical, both]);
});

it('L11 AC 20: preserves scoped FTS and vector joins on seq after VACUUM INTO and restore', () => {
  const { conn, input, add, t, other } = fixture();
  const gap = add('old', 0.1);
  conn.prepare('DELETE FROM memories WHERE seq=?').run(gap);
  add('trabalho', 1, other);
  const keep = add('trabalho', 0.9);
  const before = rank(conn, input);
  expect(before).toMatchObject([{ seq: keep, vectorRank: 1, lexicalRank: 1 }]);
  const file = join(t.dir, 'restored.db');
  conn.prepare('VACUUM INTO ?').run(file);
  const restored = new Database(file);
  cleanups.push(() => restored.close());
  load(restored);
  expect(rank(restored, input)).toEqual(before);
});

it('rejects invalid dimensions, zero norms and non-finite inputs before storage', () => {
  for (const vector of [[], new Float32Array(128), direction(NaN), direction(Infinity)])
    expect(() => normalize(vector, 128)).toThrow();
});
