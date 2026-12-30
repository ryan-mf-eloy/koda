import type {
  MatchRange,
  SearchGroup,
  SearchGroupId,
  SearchHit,
  SearchHitKind,
  SearchResult,
} from '@koda/contracts/entities/search';
import { isPullQuery, pullSearchTarget } from '@koda/contracts/lib/pull-query';
import { rawText } from '@koda/contracts/text';
import { snippetOf } from './snippet';
import { isId } from '@koda/contracts/ids';
import { toIso } from '../kernel';
import type { Db } from '../db';
import { MESSAGE_WEIGHT, messageHits, type FoldedHit } from './message-hits';
import type { SearchDocKind, SearchQueryInput } from './ports';
import {
  RENDERER_ONLY,
  ftsString,
  ofKind,
  prefixQuery,
  queryLength,
  readQuery,
  trigramQuery,
  type ReadQuery,
} from './query-text';
import { exactTaskKey } from './task-key';
import { titleMatch } from './title-match';

/**
 * `search.query` ranking (L25 §5.1) over the indexed kinds; message hits fold into the
 * conversations group (`message-hits.ts`). Reads only `search_docs` and its FTS tables.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const EXACT = 1000;
/** Candidates read per kind and tier before re-scoring, the newest first (R4508). */
const CANDIDATES = 500;
const SCOPED_DEFAULT = 50;
const UNSCOPED_DEFAULT = 5;

/** Rule 5 kind weights. */
const WEIGHT: Record<SearchDocKind, number> = {
  agent: 1.2,
  conversation: 1.0,
  message: MESSAGE_WEIGHT,
  artifact: 0.9,
  repo: 0.9,
  pull: 0.9,
  task: 1.1,
  automation: 1.0,
};

type GroupKind = Exclude<SearchDocKind, 'message'>;

interface Group {
  id: SearchGroupId;
  kinds: GroupKind[];
}
const GROUPS: readonly Group[] = [
  { id: 'agents', kinds: ['agent'] },
  { id: 'conversations', kinds: ['conversation'] },
  { id: 'tasks', kinds: ['task'] },
  { id: 'automations', kinds: ['automation'] },
  { id: 'artifacts', kinds: ['artifact'] },
  { id: 'projects', kinds: ['repo', 'pull'] },
];

const HREF: Record<GroupKind, (id: string, parent: string | null) => string> = {
  repo: (id) => '/code/' + id,
  pull: (id, parent) => '/code/' + parent + '/pulls/' + id.split('#')[1],
  artifact: (id, parent) => `/agents/${parent}?artifact=${id}`,
  agent: (id) => `/agents/${id}`,
  task: (id) => `/tasks/${id}`,
  automation: (id) => `/automations/${id}`,
  conversation: (id) => `/chat/${id}`,
};

interface DocRow {
  entity_id: string;
  parent_id: string | null;
  title: string;
  updated_at: number;
  rank?: number;
  keywords?: string;
}

interface Scored {
  row: DocRow;
  tier: number | 'exact';
  ranges: MatchRange[];
}

/** Rule 5 recency: 1.0 for the last 7 days, then linear down to 0.6 at 365 days and beyond. */
export function recency(updatedAt: number, now: number): number {
  const days = Math.max(0, (now - updatedAt) / DAY_MS);
  if (days <= 7) return 1;
  if (days >= 365) return 0.6;
  return 1 - (0.4 * (days - 7)) / (365 - 7);
}

function wantedGroups(scope: ReadQuery['scope']): Group[] {
  if (scope === undefined) return [...GROUPS];
  if (scope === 'channels' || scope === 'messages') {
    return GROUPS.filter((group) => group.id === 'conversations');
  }
  return GROUPS.filter((group) => group.id === scope);
}

export function runQuery(
  db: Db,
  now: number,
  input: SearchQueryInput,
  visible: (kind: SearchHitKind, id: string) => boolean,
): SearchResult {
  const read = readQuery(input.q, input.scope);
  if (read.scope === RENDERER_ONLY || read.text === '') return { groups: [] };
  const limit = input.limit ?? (read.scope === undefined ? UNSCOPED_DEFAULT : SCOPED_DEFAULT);
  const qlen = queryLength(read.text);

  const select = (from: string, match: string, kind: GroupKind, rank = '') =>
    db.conn
      .prepare(
        `select d.entity_id, d.parent_id, d.title, d.updated_at${rank} from ${from} f
         join search_docs d on d.rowid = f.rowid
         where f.${from} match ? and d.kind = ? and d.hidden = 0
         order by f.rowid desc limit ${CANDIDATES}`,
      )
      .all(ofKind(kind, match), kind) as DocRow[];

  const holds = db.conn.prepare('select 1 from search_docs where kind = ? limit 1').pluck();
  const groups: SearchGroup[] = [];
  const onlyMessages = read.scope === 'messages';
  for (const group of wantedGroups(read.scope)) {
    const own = group.kinds.flatMap((kind) => {
      const scored = new Map<string, Scored>();
      // Every query of a kind walks all documents of its words, so a kind without any is left out.
      if (!onlyMessages && holds.get(kind)) score(kind, scored);
      return [...scored.values()].flatMap(
        ({ row, tier, ranges }) => toHit(kind, row, ranges, tier, now) ?? [],
      );
    });
    const folded = group.id === 'conversations' ? foldMessages() : new Map<string, FoldedHit>();
    const merged = new Map(own.map((h) => [h.hit.id, h]));
    for (const message of folded.values()) {
      const known = merged.get(message.hit.id);
      if (!known || known.hit.score < message.hit.score) merged.set(message.hit.id, message);
    }
    const hits = [...merged.values()]
      .filter(({ hit }) => read.scope !== 'channels' || hit.title.startsWith('#'))
      .filter(({ hit }) => visible(hit.kind, hit.entityId))
      .sort((a, b) => b.hit.score - a.hit.score || b.at - a.at || a.hit.id.localeCompare(b.hit.id));
    if (hits.length > 0)
      groups.push({
        id: group.id,
        total: hits.length,
        items: hits.slice(0, limit).map((entry) => withSnippet(db, entry, read.text)),
      });
  }
  return { groups };

  function foldMessages(): Map<string, FoldedHit> {
    const match = prefixQuery(read.text, ['body']);
    return match ? messageHits({ db, match, qlen, now, recency }) : new Map();
  }

  function score(kind: GroupKind, scored: Map<string, Scored>): void {
    if (kind === 'pull' && isPullQuery(read.text)) {
      const exact = db.conn
        .prepare<[string], DocRow>(
          "select entity_id,parent_id,title,updated_at from search_docs where kind='pull' and hidden=0 and entity_id glob ? order by updated_at desc,entity_id",
        )
        .all('*' + read.text);
      for (const row of exact) scored.set(row.entity_id, { row, tier: 'exact', ranges: [] });
    }
    const key = kind === 'task' ? exactTaskKey(read.text) : undefined;
    if (key !== undefined) {
      // The key is the first keyword of a task document, so a label that looks like one is not it.
      const exact = select('search_fts', `{keywords} : ${ftsString(key)}`, kind, ', d.keywords');
      for (const row of exact)
        if (row.keywords?.split(' ', 1)[0] === key)
          scored.set(row.entity_id, { row, tier: 'exact', ranges: [] });
    }
    // Title tier (rule 3): prefix tokens, plus trigram infix for 3+ characters; fuzzy re-score.
    const titlePrefix = prefixQuery(read.text, ['title']);
    const trigram = trigramQuery(read.text);
    const titleRows = [
      ...(titlePrefix ? select('search_fts', titlePrefix, kind) : []),
      ...(trigram ? select('search_titles_tri', trigram, kind) : []),
    ];
    for (const row of titleRows) {
      // Both indexes find most titles, and the match below is the slow part of a common word.
      if (scored.has(row.entity_id)) continue;
      const found = titleMatch(read.text, row.title, qlen);
      if (found) scored.set(row.entity_id, { row, tier: found.score, ranges: found.ranges });
    }
    // Body tier (rule 4): bm25 over body and keywords, kept below any title hit of this query.
    const bodyPrefix = prefixQuery(read.text, ['body', 'keywords']);
    const bodyRows = bodyPrefix
      ? select('search_fts', bodyPrefix, kind, ', bm25(f.search_fts, 10.0, 1.0, 4.0, 0.0) as rank')
      : [];
    for (const row of bodyRows) {
      if (scored.has(row.entity_id)) continue;
      const strength = Math.max(0, -(row.rank ?? 0));
      scored.set(row.entity_id, { row, tier: (qlen * strength) / (1 + strength), ranges: [] });
    }
  }
}

// Read bodies only for the visible page, after folding and ranking (L25 §8).
function withSnippet(db: Db, { hit, messageId }: FoldedHit, query: string): SearchHit {
  if (!messageId && (hit.kind === 'agent' || hit.kind === 'conversation' || hit.kind === 'repo'))
    return hit;
  const body = db.conn
    .prepare('select body from search_docs where kind=? and entity_id=?')
    .pluck()
    .get(messageId ? 'message' : hit.kind, messageId ?? hit.entityId) as string | undefined;
  if (!body) return hit;
  const { snippet, ranges: snippetRanges } = snippetOf(body, query);
  if (messageId) return { ...hit, snippet, snippetRanges, subtitle: rawText(snippet) };
  return snippetRanges.length ? { ...hit, snippet, snippetRanges } : hit;
}

function toHit(
  kind: GroupKind,
  row: DocRow,
  ranges: MatchRange[],
  tier: number | 'exact',
  now: number,
): { hit: SearchHit; at: number } | null {
  const base = {
    id: `${kind}:${row.entity_id}`,
    title: row.title,
    ranges,
    at: toIso(row.updated_at),
    href: HREF[kind](row.entity_id, row.parent_id),
    score: tier === 'exact' ? EXACT : tier * WEIGHT[kind] * recency(row.updated_at, now),
  };
  const id = row.entity_id;
  // A row whose id does not carry its kind's prefix is not served (the index is data, L25 §7).
  if (kind === 'repo')
    return isId('rep', id) ? { hit: { ...base, kind, entityId: id }, at: row.updated_at } : null;
  if (kind === 'pull') {
    const target = pullSearchTarget(id);
    return target && target.repoId === row.parent_id
      ? { hit: { ...base, kind, entityId: id }, at: row.updated_at }
      : null;
  }
  if (kind === 'artifact') {
    return isId('art', id) && row.parent_id && isId('agt', row.parent_id)
      ? { hit: { ...base, kind, entityId: id }, at: row.updated_at }
      : null;
  }
  if (kind === 'agent') {
    return isId('agt', id) ? { hit: { ...base, kind, entityId: id }, at: row.updated_at } : null;
  }
  if (kind === 'task')
    return isId('tsk', id) ? { hit: { ...base, kind, entityId: id }, at: row.updated_at } : null;
  if (kind === 'automation')
    return isId('aut', id) ? { hit: { ...base, kind, entityId: id }, at: row.updated_at } : null;
  return isId('cnv', id) ? { hit: { ...base, kind, entityId: id }, at: row.updated_at } : null;
}
