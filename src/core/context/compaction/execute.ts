import { idSchema } from '@koda/contracts/schemas/ids';
import { KodaError } from '../../kernel';
import type { CompactionDeps } from './deps';
import { check, apply, type Job, type Result } from './persist';
import { prunable, replacePruned, turns, splitTail, fit } from './layout';
import { projection, visible } from './project';
import { restore } from './restore';
import { windowOf } from './session';
import { summarise } from './summary';
import type { HistoryEntry } from '../ports';
import { o200kCount } from '../tokens/tokenizer';

export interface Request {
  entries?: readonly HistoryEntry[];
  prefix?: number;
  nextId?: string;
  target?: number;
}
export async function execute(d: CompactionDeps, j: Job, r: Request) {
  check(d, j);
  const s = j.session;
  if (s.runtime !== 'native') {
    if (!d.runtime?.supports(s.runtime)) throw new KodaError('context.unsupported_by_runtime');
    const after = await d.runtime.compact(s.id, j.stop.signal, j.focus);
    return apply(d, j, { strategy: 'runtime', prunes: [], tainted: false, after });
  }
  const model = windowOf(d, s),
    next = r.nextId ? windowOf(d, s, r.nextId) : undefined;
  const { limit, threshold } = next ?? model;
  const target = r.target ?? Math.max(0, threshold - Math.floor(limit * 0.1));
  const all = visible(r.entries ?? (await d.messages.history(s.id)));
  check(d, j);
  const native = model.native && !next && j.trigger !== 'overflow';
  const base = projection(d, s.id, all, model.id, !native);
  const prunes = native ? [] : prunable(base.entries);
  const prefix = r.prefix ?? 0;
  const list = turns(replacePruned(base.entries, prunes));
  const after = prefix + list.reduce((n, t) => n + t.tokens, 0) + o200kCount(base.preamble ?? '');
  j.before = Math.max(j.before, after + prunes.reduce((n, p) => n + p.tokens, 0));
  const tainted = base.tainted || d.taint.state(s.id) === 'tainted';
  if (prunes.length && after <= target && j.trigger === 'auto')
    return apply(d, j, { strategy: 'prune', after, prunes, tainted });
  const { range, tail } = splitTail(list, threshold);
  if (!range.length) {
    if (prunes.length && !next) return apply(d, j, { strategy: 'prune', after, prunes, tainted });
    throw new KodaError(next ? 'handoff.failed' : 'context.nothing_to_compact');
  }
  const covered = range.flatMap((t) => t.entries);
  const text = range.map((t) => t.text).join('\n\n');
  const result: Result = {
    strategy: 'summary',
    prunes,
    tainted,
    after: 0,
    through: covered.at(-1)!.messageId,
    from: base.info?.from ?? covered[0]!.messageId,
    ...(base.info ? { start: base.info.start } : {}),
  };
  if (native && d.native) {
    result.strategy = 'native';
    result.native = await d.native.compact({
      modelId: model.id,
      threshold,
      transcript: d.redactor.redact(text).text,
      signal: j.stop.signal,
    });
  } else {
    try {
      let call = 0;
      const answer = await summarise({
        nextKey(modelId) {
          const slug = modelId.slice(modelId.indexOf(':') + 1);
          const key = j.id + ':0:' + ++call + ':' + slug + ':0';
          result.usageKey = key;
          return key;
        },
        clock: d.clock,
        net: d.net,
        model,
        ...(next ? { next } : {}),
        ...(j.focus ? { focus: j.focus } : {}),
        signal: j.stop.signal,
        attribution: {
          sessionId: s.id,
          conversationId: s.conversation_id,
          agentId: idSchema('agt').parse(s.agent_id),
          ...(j.runId ? { runId: j.runId } : {}),
        },
        previous: base.previous,
        range: text,
        redact: (value) => d.redactor.redact(value).text,
      });
      result.summary = answer.text;
      result.modelId = answer.modelId;
    } catch (error) {
      if (!(error instanceof KodaError) || error.code !== 'context.compaction_failed') throw error;
      result.strategy = 'truncate';
    }
  }
  const failed = result.strategy === 'truncate';
  const items = native ? [] : restore(d, s, all, covered, failed);
  const layout = fit({
    prefix,
    limit,
    threshold: failed || j.trigger === 'overflow' ? target : threshold,
    summary: o200kCount(result.summary ?? ''),
    tail,
    items,
  });
  result.tail = layout.tail[0]!.entries[0]!.messageId;
  if (layout.tail.length < tail.length)
    result.through = tail[tail.length - layout.tail.length - 1]!.entries.at(-1)!.messageId;
  result.items = layout.items.map((i) => i.text);
  result.after = layout.total;
  return apply(d, j, result);
}
