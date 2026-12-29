import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SearchResultSchema } from '@koda/contracts/entities/search';
import { createKernelMeta } from '../db';
import { migratedTestDb, type MigratedTestDb } from '../db/testing';
import type { SearchDocKind, SearchDocument, SearchService, SearchSource } from './ports';
import { createSearch } from './service';

const DAY = 24 * 60 * 60 * 1000;

/** An owner's source over an in-memory map; `put`/`drop` append its feed row like a command. */
function fakeSource(t: MigratedTestDb, kind: SearchDocKind, topic: string) {
  const docs = new Map<string, SearchDocument>();
  const touch = (id: string, op: 'upsert' | 'delete') =>
    t.db.write((tx) => t.feed.append(tx, [{ topic, entityId: id, op }]));
  const source: SearchSource = {
    kind,
    topic,
    document: (id) => docs.get(id) ?? null,
    entityIds: () => [...docs.keys()],
  };
  return {
    source,
    put(id: string, doc: Partial<SearchDocument> & { title: string }) {
      docs.set(id, {
        body: '',
        keywords: '',
        parentId: null,
        hidden: false,
        updatedAt: t.clock.now(),
        ...doc,
      });
      touch(id, 'upsert');
    },
    drop(id: string) {
      docs.delete(id);
      touch(id, 'delete');
    },
  };
}

let t: MigratedTestDb;
let agents: ReturnType<typeof fakeSource>;
let conversations: ReturnType<typeof fakeSource>;
let search: SearchService;

function open() {
  const s = createSearch({
    ...t,
    meta: createKernelMeta(t),
    onFeedAppended: (handler) => t.bus.on('feed.appended', handler),
  });
  s.register(agents.source);
  s.register(conversations.source);
  s.start();
  return s;
}

const agt = (n: number) => `agt_01J${String(n).padStart(23, '0')}`;
const cnv = (n: number) => `cnv_01J${String(n).padStart(23, '0')}`;

beforeEach(() => {
  t = migratedTestDb();
  agents = fakeSource(t, 'agent', 'agents');
  conversations = fakeSource(t, 'conversation', 'conversations');
  search = open();
});
afterEach(() => {
  search.stop();
  t.close();
});

const q = (text: string, extra: { scope?: 'agents' | 'channels'; limit?: number } = {}) => {
  const result = search.query({ q: text, ...extra }, 'local-desktop');
  expect(SearchResultSchema.safeParse(result).success).toBe(true);
  return result;
};
const titles = (text: string, extra?: Parameters<typeof q>[1]) =>
  q(text, extra).groups.flatMap((group) => group.items.map((item) => item.title));

describe('search.query ranking (L25 §5.1)', () => {
  it('L25 AC 2: accents fold and "pay saf" highlights both words', () => {
    conversations.put(cnv(1), { title: 'Configurações da conta' });
    conversations.put(cnv(2), { title: 'Pay button ignores first tap on Safari' });
    expect(titles('configuracoes')).toEqual(['Configurações da conta']);
    const hit = q('pay saf').groups[0]?.items[0];
    expect(hit).toMatchObject({
      kind: 'conversation',
      title: 'Pay button ignores first tap on Safari',
      href: `/chat/${cnv(2)}`,
    });
    const highlighted = (hit?.ranges ?? []).map(([s, e]) => hit?.title.slice(s, e));
    expect(highlighted).toEqual(['Pay', 'Saf']);
  });

  it('L25 AC 6: FTS syntax in the query never throws and matches literally', () => {
    conversations.put(cnv(1), { title: 'Parser fails on NEAR( and "quoted" * text' });
    conversations.put(cnv(2), { title: 'Near the end' });
    for (const text of ['"', '*', 'NEAR(', '"quoted"', 'AND OR NOT', 'title:x', '^x', '-', '(']) {
      expect(() => q(text)).not.toThrow();
    }
    expect(titles('NEAR(')).toContain('Parser fails on NEAR( and "quoted" * text');
    expect(titles('"quoted"')).toEqual(['Parser fails on NEAR( and "quoted" * text']);
    expect(titles('" *')).toEqual(['Parser fails on NEAR( and "quoted" * text']);
  });

  it('groups agents before conversations, weights agents, caps each group and counts the total', () => {
    for (let i = 1; i <= 7; i++) conversations.put(cnv(i), { title: `Launch plan ${i}` });
    agents.put(agt(1), { title: 'Launcher', keywords: 'Writer' });
    const result = q('launch');
    expect(result.groups.map((g) => [g.id, g.total, g.items.length])).toEqual([
      ['agents', 1, 1],
      ['conversations', 7, 5],
    ]);
    expect(result.groups[0]?.items[0]).toMatchObject({ kind: 'agent', href: `/agents/${agt(1)}` });
    expect(q('launch', { scope: 'agents' }).groups.map((g) => g.id)).toEqual(['agents']);
    expect(q('launch', { limit: 2 }).groups[1]?.items).toHaveLength(2);
    expect(q('@launch').groups.map((g) => g.id)).toEqual(['agents']);
    expect(q('>launch').groups).toEqual([]);
  });

  it('finds infixes through the trigram table and bodies and keywords below titles', () => {
    conversations.put(cnv(1), { title: 'Weekly sync', keywords: 'Ada roadmap' });
    conversations.put(cnv(2), { title: 'Roadmap review' });
    expect(titles('admap')).toEqual(['Roadmap review']);
    expect(titles('roadmap')).toEqual(['Roadmap review', 'Weekly sync']);
    const body = q('roadmap').groups[0]?.items[1];
    expect(body?.ranges).toEqual([]);
  });

  it('folds accents in trigram infix matches, both ways', () => {
    conversations.put(cnv(1), { title: 'Relatório trimestral' });
    conversations.put(cnv(2), { title: 'Relatorio anual' });
    expect(titles('latorio').sort()).toEqual(['Relatorio anual', 'Relatório trimestral']);
    expect(titles('latório').sort()).toEqual(['Relatorio anual', 'Relatório trimestral']);
    // A decomposed accent (NFD input) folds the same way.
    expect(titles('lato\u0301rio').sort()).toEqual(['Relatorio anual', 'Relatório trimestral']);
  });

  it('R4508: a word in more titles than a search reads still finds the newest ones', () => {
    t.db.write(() => {
      const insert = t.db.conn.prepare(
        `insert into search_docs (kind, entity_id, title, body, keywords, updated_at)
         values ('conversation', ?, ?, 'release notes', '', ?)`,
      );
      for (let i = 1; i <= 700; i++)
        insert.run(cnv(i), `Harbour ${String(i)}`, t.clock.now() - (700 - i) * DAY);
    });
    expect(titles('harbour', { limit: 1 })).toEqual(['Harbour 700']);
    expect(titles('release', { limit: 1 })).toEqual(['Harbour 700']);
    // The kind is a word of the index, not of the document.
    expect(titles('conversation')).toEqual([]);
  });

  it('ranks recent above old with the recency decay', () => {
    conversations.put(cnv(1), { title: 'Budget', updatedAt: t.clock.now() - 400 * DAY });
    conversations.put(cnv(2), { title: 'Budget', updatedAt: t.clock.now() - DAY });
    const items = q('budget').groups[0]?.items ?? [];
    expect(items.map((i) => i.entityId)).toEqual([cnv(2), cnv(1)]);
    expect((items[1]?.score ?? 0) / (items[0]?.score ?? 1)).toBeCloseTo(0.6, 5);
  });

  it('L25 AC 4: hidden documents never appear', () => {
    conversations.put(cnv(1), { title: 'Nightly report run', hidden: true });
    conversations.put(cnv(2), { title: 'Nightly report' });
    expect(titles('nightly')).toEqual(['Nightly report']);
    expect(titles('nightly', { scope: 'channels' })).toEqual([]);
  });
});

describe('indexing from the change feed (L25 §2.1)', () => {
  it('follows upserts and deletes, and survives a restart from its cursor', () => {
    conversations.put(cnv(1), { title: 'Alpha' });
    expect(titles('alpha')).toEqual(['Alpha']);
    conversations.put(cnv(1), { title: 'Beta' });
    expect(titles('alpha')).toEqual([]);
    search.stop();
    conversations.put(cnv(2), { title: 'Gamma' });
    conversations.drop(cnv(1));
    search = open();
    expect(titles('gamma')).toEqual(['Gamma']);
    expect(titles('beta')).toEqual([]);
  });

  it('L25 AC 18: rebuilding from scratch gives the same results as incremental indexing', () => {
    agents.put(agt(1), { title: 'Nova', body: 'Plans launches', keywords: 'Lead' });
    agents.put(agt(2), { title: 'Rune', body: 'Reviews code', keywords: 'Reviewer', hidden: true });
    conversations.put(cnv(1), { title: 'Launch checklist', keywords: 'Nova' });
    conversations.put(cnv(2), { title: 'Code review rota', keywords: 'Rune q3' });
    conversations.put(cnv(3), { title: 'Old launch', updatedAt: t.clock.now() - 90 * DAY });
    conversations.drop(cnv(3));
    const queries = ['launch', 'nova', 'code', 'rev', 'q3', 'la', 'review rota'];
    const before = queries.map((text) => q(text));
    const docs = () =>
      t.db.conn.prepare('select kind, entity_id, title from search_docs order by 1, 2').all();
    const docsBefore = docs();
    search.rebuild();
    expect(queries.map((text) => q(text))).toEqual(before);
    expect(docs()).toEqual(docsBefore);
    expect(
      t.db.conn.prepare("insert into search_fts (search_fts) values ('integrity-check')").run(),
    ).toBeTruthy();
  });

  it('rebuilds when the feed no longer holds its cursor', () => {
    conversations.put(cnv(1), { title: 'Alpha' });
    search.stop();
    conversations.put(cnv(2), { title: 'Beta' });
    t.clock.advance(2 * DAY);
    t.feed.prune({ maxAgeMs: DAY, keepNewest: 0 });
    search = open();
    expect(titles('beta')).toEqual(['Beta']);
  });
});
