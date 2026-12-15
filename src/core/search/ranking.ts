import type {
  MatchRange,
  SearchGroup,
  SearchGroupId,
  SearchHit,
  SearchResult,
} from '@koda/contracts/entities/search';
import { isId } from '@koda/contracts/ids';
import { fuzzyMatch } from '@koda/contracts/lib/fuzzy';
import { toIso } from '../kernel';
import type { Db } from '../db';
import { MESSAGE_WEIGHT, messageHits, type FoldedHit } from './message-hits';
import type { SearchDocKind, SearchQueryInput } from './ports';
import {
  RENDERER_ONLY,
  prefixQuery,
  queryLength,
  readQuery,
  trigramQuery,
  type ReadQuery,
} from './query-text';

/**
 * `search.query` ranking (L25 §5.1) over the indexed kinds; message hits fold into the
 * conversations group (`message-hits.ts`). Reads only `search_docs` and its FTS tables.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** Candidates read per kind and tier before re-scoring. */
const CANDIDATES = 500;
const SCOPED_DEFAULT = 50;
const UNSCOPED_DEFAULT = 5;

/** Rule 5 kind weights. */
const WEIGHT: Record<SearchDocKind, number> = {
  agent: 1.2,
  conversation: 1.0,
  message: MESSAGE_WEIGHT,
};

type GroupKind = Exclude<SearchDocKind, 'message'>;

/** The groups in the UI order (rule 6) and the kind each holds. */
const GROUPS: readonly { id: SearchGroupId; kind: GroupKind }[] = [
  { id: 'agents', kind: 'agent' },
  { id: 'conversations', kind: 'conversation' },
];

const HREF: Record<GroupKind, (id: string) => string> = {
  agent: (id) => `/agents/${id}`,
  conversation: (id) => `/chat/${id}`,
};

interface DocRow {
  entity_id: string;
  title: string;
  updated_at: number;
  rank?: number;
}

interface Scored {
  row: DocRow;
  tier: number;
  ranges: MatchRange[];
}

/** Rule 5 recency: 1.0 for the last 7 days, then linear down to 0.6 at 365 days and beyond. */
export function recency(updatedAt: number, now: number): number {
  const days = Math.max(0, (now - updatedAt) / DAY_MS);
  if (days <= 7) return 1;
  if (days >= 365) return 0.6;
  return 1 - (0.4 * (days - 7)) / (365 - 7);
}

function wantedGroups(scope: ReadQuery['scope']): { id: SearchGroupId; kind: GroupKind }[] {
  if (scope === undefined) return [...GROUPS];
  if (scope === 'channels' || scope === 'messages') {
    return GROUPS.filter((group) => group.id === 'conversations');
  }
  return GROUPS.filter((group) => group.id === scope);
}

export function runQuery(db: Db, now: number, input: SearchQueryInput): SearchResult {
  const read = readQuery(input.q, input.scope);
  if (read.scope === RENDERER_ONLY || read.text === '') return { groups: [] };
  const limit = input.limit ?? (read.scope === undefined ? UNSCOPED_DEFAULT : SCOPED_DEFAULT);
  const qlen = queryLength(read.text);

  const select = (from: string, match: string, kind: GroupKind, rank = '') =>
    db.conn
      .prepare(
        `select d.entity_id, d.title, d.updated_at${rank} from ${from} f
         join search_docs d on d.rowid = f.rowid
         where f.${from} match ? and d.kind = ? and d.hidden = 0 limit ${CANDIDATES}`,
      )
      .all(match, kind) as DocRow[];

  const groups: SearchGroup[] = [];
  const onlyMessages = read.scope === 'messages';
  for (const group of wantedGroups(read.scope)) {
    const scored = new Map<string, Scored>();
    if (!onlyMessages) score(group.kind, scored);
    const folded = group.kind === 'conversation' ? foldMessages() : new Map<string, FoldedHit>();
    const own = [...scored.values()].flatMap(
      ({ row, tier, ranges }) => toHit(group.kind, row, ranges, tier, now) ?? [],
    );
    const merged = new Map(own.map((h) => [h.hit.id, h]));
    for (const message of folded.values()) {
      const known = merged.get(message.hit.id);
      if (!known || known.hit.score < message.hit.score) merged.set(message.hit.id, message);
    }
    const hits = [...merged.values()]
      .filter(({ hit }) => read.scope !== 'channels' || hit.title.startsWith('#'))
      .sort((a, b) => b.hit.score - a.hit.score || b.at - a.at || a.hit.id.localeCompare(b.hit.id))
      .map(({ hit }) => hit);
    if (hits.length > 0)
      groups.push({ id: group.id, total: hits.length, items: hits.slice(0, limit) });
  }
  return { groups };

  function foldMessages(): Map<string, FoldedHit> {
    const match = prefixQuery(read.text, ['body']);
    return match ? messageHits({ db, match, text: read.text, qlen, now, recency }) : new Map();
  }

  function score(kind: GroupKind, scored: Map<string, Scored>): void {
    // Title tier (rule 3): prefix tokens, plus trigram infix for 3+ characters; fuzzy re-score.
    const titlePrefix = prefixQuery(read.text, ['title']);
    const trigram = trigramQuery(read.text);
    const titleRows = [
      ...(titlePrefix ? select('search_fts', titlePrefix, kind) : []),
      ...(trigram ? select('search_titles_tri', trigram, kind) : []),
    ];
    for (const row of titleRows) {
      const fuzzy = fuzzyMatch(read.text, row.title);
      if (!fuzzy || fuzzy.score < qlen || scored.has(row.entity_id)) continue;
      scored.set(row.entity_id, { row, tier: fuzzy.score, ranges: fuzzy.ranges });
    }
    // Body tier (rule 4): bm25 over body and keywords, kept below any title hit of this query.
    const bodyPrefix = prefixQuery(read.text, ['body', 'keywords']);
    const bodyRows = bodyPrefix
      ? select('search_fts', bodyPrefix, kind, ', bm25(f.search_fts, 10.0, 1.0, 4.0) as rank')
      : [];
    for (const row of bodyRows) {
      if (scored.has(row.entity_id)) continue;
      const strength = Math.max(0, -(row.rank ?? 0));
      scored.set(row.entity_id, { row, tier: (qlen * strength) / (1 + strength), ranges: [] });
    }
  }
}

function toHit(
  kind: GroupKind,
  row: DocRow,
  ranges: MatchRange[],
  tier: number,
  now: number,
): { hit: SearchHit; at: number } | null {
  const base = {
    id: `${kind}:${row.entity_id}`,
    title: row.title,
    ranges,
    at: toIso(row.updated_at),
    href: HREF[kind](row.entity_id),
    score: tier * WEIGHT[kind] * recency(row.updated_at, now),
  };
  const id = row.entity_id;
  // A row whose id does not carry its kind's prefix is not served (the index is data, L25 §7).
  if (kind === 'agent') {
    return isId('agt', id) ? { hit: { ...base, kind, entityId: id }, at: row.updated_at } : null;
  }
  return isId('cnv', id) ? { hit: { ...base, kind, entityId: id }, at: row.updated_at } : null;
}
