import { excerpt, messageMatches, searchableText } from './search-excerpts';
import { fuzzyMatch, wordPrefixMatch } from '@koda/contracts/lib/fuzzy';
import type { Agent } from '@koda/contracts/entities/agent';
import type { Conversation } from '@koda/contracts/entities/conversation';
import { fail, optionalKey, record, result } from '../kernel';
import type { MockContext, MockHandlers } from './types';

/** L25 §5.1 rule 6: 5 hits per group without a scope, 50 inside one. */
const UNSCOPED_LIMIT = 5;
const SCOPED_LIMIT = 50;
const PREFIXES: Record<string, string> = { '@': 'agents', '#': 'channels' };

interface Doc {
  kind: 'agent' | 'conversation' | 'artifact';
  excerpt?: string;
  message?: boolean;
  entityId: string;
  title: string;
  body: string[];
  updatedAt: string;
  href: string;
}

function agentDoc(agent: Agent): Doc {
  return {
    kind: 'agent',
    entityId: agent.id,
    title: agent.name,
    body: [agent.role, agent.description],
    updatedAt: agent.updatedAt,
    href: `/agents/${agent.id}`,
  };
}

function conversationDoc(row: Conversation): Doc {
  return {
    kind: 'conversation',
    entityId: row.id,
    title: row.kind === 'channel' ? `#${row.title}` : row.title,
    body: [row.preview, row.tag ?? ''],
    updatedAt: row.lastMessageAt ?? row.updatedAt,
    href: `/chat/${row.id}`,
  };
}

/** The real Core's tiers in small: fuzzy title matches first, then word-prefix body matches. */
function rank(text: string, docs: Doc[], channelsOnly: boolean) {
  const seen = new Set<string>();
  const length = text.replace(/\s+/g, '').length;
  return docs
    .filter((doc) => !channelsOnly || doc.title.startsWith('#'))
    .flatMap((doc) => {
      const title = !doc.message && fuzzyMatch(text, doc.title);
      if (title && title.score >= length)
        return [{ doc, ranges: title.ranges, score: title.score }];
      const body = Math.max(-1, ...doc.body.map((part) => wordPrefixMatch(text, part) ?? -1));
      return body >= 0 ? [{ doc, ranges: [], score: body * (doc.message ? 0.7 : 0.5) }] : [];
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.doc.updatedAt.localeCompare(a.doc.updatedAt) ||
        a.doc.entityId.localeCompare(b.doc.entityId),
    )
    .filter(({ doc }) => {
      if (seen.has(doc.entityId)) return false;
      seen.add(doc.entityId);
      return true;
    });
}

function conversations(ctx: MockContext, text: string, scope?: string) {
  const docs: Doc[] = [];
  for (const row of ctx.state.conversations.values()) {
    if (row.hidden || row.status === 'archived') continue;
    const doc = conversationDoc(row);
    if (scope !== 'messages') docs.push(doc);
    const match = messageMatches(ctx, row.id, text);
    if (match)
      docs.push({
        ...doc,
        message: true,
        body: [match.body],
        excerpt: match.body,
        updatedAt: match.message.createdAt,
        href: doc.href + '?message=' + match.message.id,
      });
  }
  return docs;
}

function artifacts(ctx: MockContext) {
  const docs: Doc[] = [];
  for (const row of ctx.state.artifacts.values()) {
    const { id, title, agentId, state, updatedAt } = row.item;
    if (
      state !== 'present' ||
      !ctx.state.agents.some((a) => a.id === agentId && a.state !== 'archived')
    )
      continue;
    const body = searchableText(row);
    docs.push({
      kind: 'artifact',
      title,
      entityId: id,
      body: [body],
      excerpt: body,
      updatedAt,
      href: '/agents/' + agentId + '?artifact=' + id,
    });
  }
  return docs;
}

function wanted(ctx: MockContext, text: string, scope?: string) {
  return [
    {
      id: 'agents',
      docs: () => ctx.state.agents.filter((a) => a.state !== 'archived').map(agentDoc),
      on: !scope || scope === 'agents',
    },
    {
      id: 'conversations',
      docs: () => conversations(ctx, text, scope),
      on: !scope || ['conversations', 'channels', 'messages'].includes(scope),
    },
    { id: 'artifacts', docs: () => artifacts(ctx), on: !scope || scope === 'artifacts' },
  ];
}
function query(input: Record<string, unknown>, ctx: MockContext) {
  if (typeof input.q !== 'string' || input.q.length < 1) fail('rpc.invalid_input', 'q');
  let scope = typeof input.scope === 'string' ? input.scope : undefined;
  let text = input.q.trim();
  const prefix = PREFIXES[text.charAt(0)];
  if (!scope && prefix) {
    scope = prefix;
    text = text.slice(1).trim();
  }
  if (!text) return { groups: [] };
  const limit =
    typeof input.limit === 'number' ? input.limit : scope ? SCOPED_LIMIT : UNSCOPED_LIMIT;
  const groups = wanted(ctx, text, scope)
    .filter((group) => group.on)
    .map((group) => {
      const ranked = rank(text, group.docs(), scope === 'channels');
      return {
        id: group.id,
        total: ranked.length,
        items: ranked.slice(0, limit).map(({ doc, ranges, score }) => ({
          id: `${doc.kind}:${doc.entityId}`,
          kind: doc.kind,
          entityId: doc.entityId,
          title: doc.title,
          ranges,
          ...excerpt(doc.excerpt, text, !!doc.message),
          at: doc.updatedAt,
          href: doc.href,
          score,
        })),
      };
    })
    .filter((group) => group.total > 0);
  return { groups };
}

export const searchHandlers: MockHandlers = {
  // Search scans the current rows on every query, so its index is already up to date.
  'search.rebuild': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'search.rebuild', () =>
      result({ ok: true }, ctx.kernel.head),
    ),
  'search.query': (input, ctx) => query(record(input), ctx),
};
