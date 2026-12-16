import * as z from 'zod';
import { KodaError, type KodaErrorCode } from '../kernel';
import { Recorded, WriteCall, type Call } from './run';
import { validate } from './rows';
import { Remember, Forget, type agentWrites } from './writes';
import { Search, entryTokens, truncate } from './recall';
import { fromSnapshot, type LocalQuery, type Snapshot } from './snapshot';
import type { MemoryDeps } from './ports';

const Deferred = z.strictObject({
  call: WriteCall.omit({ signal: true }).extend({ recorded: Recorded }),
  request: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('remember'), input: Remember }),
    z.strictObject({ kind: z.literal('forget_memory'), input: Forget }),
  ]),
});
type Host = Pick<MemoryDeps, 'db' | 'meta' | 'redactor' | 'estimateTokens'> & {
  agentId: string;
  local?: LocalQuery;
};
export function hostMemory(d: Host) {
  const key = 'memory.deferred.' + d.agentId;
  const read = () => z.array(Deferred).parse(d.meta.get(key) ?? []);
  function defer(kind: 'remember' | 'forget_memory', input: unknown, ctx: Call) {
    const { signal, ...call } = WriteCall.parse(ctx);
    signal?.throwIfAborted();
    const entry = Deferred.parse({ call, request: { kind, input } });
    if (entry.request.kind === 'remember') validate(d, entry.request.input, false);
    if (d.redactor.containsSecret(JSON.stringify(entry.call)))
      throw new KodaError('memory.contains_secret');
    d.db.write((tx) => d.meta.set(tx, key, [...read(), entry]));
    return { memory_id: null, status: 'deferred' as const };
  }
  async function replay(home: ReturnType<typeof agentWrites>) {
    for (const entry of read()) {
      const { request, call } = entry;
      if (request.kind === 'remember') await home.remember(request.input, call);
      else await home.forget(request.input, call);
      d.db.write((tx) => {
        const pending = read();
        if (JSON.stringify(pending[0]) === JSON.stringify(entry))
          d.meta.set(tx, key, pending.slice(1));
      });
    }
  }
  return {
    defer,
    replay,
    async search(input: unknown, copy?: Snapshot) {
      if (!copy || copy.agentId !== d.agentId)
        throw new KodaError('host.home_unreachable' as KodaErrorCode, { retryable: true });
      const { query, limit, scope, kind } = Search.parse(input);
      const items =
        scope === 'workspace'
          ? []
          : await fromSnapshot(
              copy,
              { agentId: d.agentId, mode: 'search', query, limit, ...(kind ? { kind } : {}) },
              d.local,
            );
      return { items };
    },
    async recall(query: string, copy?: Snapshot) {
      if (!copy || !query.trim()) return [];
      const result = await fromSnapshot(
        copy,
        { agentId: d.agentId, mode: 'auto', query: truncate(d, query), limit: 5 },
        d.local,
      );
      let remaining = 1000;
      return result.filter((entry) => {
        const tokens = entryTokens(d, entry);
        if (tokens > remaining) return false;
        remaining -= tokens;
        return true;
      });
    },
  };
}
