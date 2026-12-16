import { idSchema } from '@koda/contracts/schemas/ids';
import { KodaError } from '../../kernel';
import type { CompactionDeps } from './deps';
import { check, apply, type Job, type Result } from './persist';
import { prunable, replacePruned, turns, splitTail, fit } from './layout';
import { projection, visible, summaryPreamble } from './project';
import { restore } from './restore';
import { windowOf } from './session';
import { summarise } from './summary';
import type { CompactionInput, HistoryEntry } from '../ports';
import { o200kCount } from '../tokens/tokenizer';

export interface Request extends Partial<CompactionInput> {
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
  const { entries, measure } = r.entries
    ? r
    : ((await d.prepare?.(s.id, r.nextId ?? s.model_id, j.stop.signal)) ?? r);
  const all = visible(entries ?? (await d.messages.history(s.id)));
  check(d, j);
  const plan = historyPlan(d, j, r, { entries: all, measure });
  const { next, threshold, target, base, prunes, list, after, prune, tainted } = plan;
  if (prunes.length && after <= target && j.trigger === 'auto') return prune();
  const { range, tail } = splitTail(list, threshold);
  if (!range.length) {
    if (prunes.length && !next) return prune();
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
  await compactRange(d, j, plan, result, text);
  return finish(d, j, plan, result, covered, tail);
}

function historyPlan(
  d: CompactionDeps,
  j: Job,
  r: Request,
  { entries: all, measure }: CompactionInput,
) {
  const s = j.session;
  const model = windowOf(d, s),
    next = r.nextId ? windowOf(d, s, r.nextId) : undefined;
  const { limit, threshold } = next ?? model;
  const target = r.target ?? Math.max(0, threshold - Math.floor(limit * 0.1));
  const native = model.native && !next && j.trigger !== 'overflow';
  const base = projection(d, s.id, all, model.id, !native);
  const prunes = native ? [] : prunable(base.entries);
  const prefix = measure?.estimate([], null).estimateTokens ?? r.prefix ?? 0;
  const list = turns(replacePruned(base.entries, prunes), measure);
  const pruned = measure?.estimate(
    list.flatMap((t) => t.entries),
    base.preamble,
  );
  const after =
    pruned?.estimateTokens ??
    prefix + list.reduce((n, t) => n + t.tokens, 0) + o200kCount(base.preamble ?? '');
  j.before = Math.max(
    j.before,
    measure?.estimate(base.entries, base.preamble).estimateTokens ??
      after + prunes.reduce((n, p) => n + p.tokens, 0),
  );
  const tainted = base.tainted || d.taint.state(s.id) === 'tainted';
  const prune = () =>
    apply(d, j, {
      strategy: 'prune',
      after,
      prunes,
      tainted,
      ...(pruned ? { categories: pruned.categories } : {}),
    });

  return {
    model,
    next,
    threshold,
    target,
    native,
    base,
    prunes,
    list,
    after,
    prune,
    tainted,
    all,
    measure,
    prefix,
    limit,
  };
}

function finish(
  d: CompactionDeps,
  j: Job,
  plan: ReturnType<typeof historyPlan>,
  result: Result,
  covered: HistoryEntry[],
  tail: ReturnType<typeof turns>,
) {
  const s = j.session;
  const { threshold, target, native, tainted, all, measure, prefix, limit, prune } = plan;
  const failed = result.strategy === 'truncate';
  const items = native ? [] : restore(d, s, all, covered, failed);
  const preambleFor = (texts: string[], through = result.through!) =>
    summaryPreamble(s.id, j.id, tainted, result.summary ?? '', {
      from: result.from!,
      through,
      items: texts,
    });
  const layout = fit({
    prefix,
    ...(measure
      ? {
          suffixTokens: (offset: number, kept: typeof items) => {
            if (!offset) return plan.after;
            const through = plan.list[offset - 1]!.entries.at(-1)!.messageId;
            return measure.estimate(
              plan.list.slice(offset).flatMap((t) => t.entries),
              preambleFor(
                kept.map((i) => i.text),
                through,
              ),
            ).estimateTokens;
          },
          overhead: (kept: typeof items) =>
            measure.estimate([], preambleFor(kept.map((i) => i.text))).estimateTokens,
        }
      : {}),
    limit,
    threshold: failed || j.trigger === 'overflow' ? target : threshold,
    summary: o200kCount(result.summary ?? ''),
    tail: failed ? plan.list : tail,
    truncate: failed,
    items,
  });
  result.tail = layout.tail[0]!.entries[0]!.messageId;
  const dropped = plan.list.length - layout.tail.length;
  if (!dropped) {
    // A failed optional summary cannot justify advancing an already fitting boundary.
    if (result.prunes.length) return prune();
    throw new KodaError('context.compaction_failed');
  }
  result.through = plan.list[dropped - 1]!.entries.at(-1)!.messageId;
  result.items = layout.items.map((i) => i.text);
  const preamble = preambleFor(result.items);
  const final = measure?.estimate(
    layout.tail.flatMap((t) => t.entries),
    preamble,
  );
  if (final) result.categories = final.categories;
  result.after = final?.estimateTokens ?? layout.total;
  if (result.after > limit) throw new KodaError('context.window_exceeded');
  return apply(d, j, result);
}

async function compactRange(
  d: CompactionDeps,
  j: Job,
  plan: ReturnType<typeof historyPlan>,
  result: Result,
  text: string,
) {
  const s = j.session;
  const { native, model, next, threshold, base } = plan;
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
}
