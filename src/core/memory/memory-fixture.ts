import { vi } from 'vitest';
import type { Id } from '@koda/contracts/ids';
import type { MemoryDeps } from './ports';
import { embeddingFixture } from './testing';
import { importNotes } from './library';
import { seededRandom } from '../kernel';
export { caller } from './testing';
export const note = { kind: 'fact', title: 'Postal', content: 'pessoal' } as const;
export function memoryFixture(
  t: Parameters<typeof embeddingFixture>[0],
  run: { agentId: Id<'agt'>; runId: Id<'run'>; sessionId: Id<'ses'> },
  clean: (() => Promise<void>)[],
) {
  const h = embeddingFixture(t, run.agentId, clean, true);
  const appendBlock = vi.fn();
  const d: MemoryDeps = {
    ...h.deps,
    logger: { warn: vi.fn() },
    embeddings: h.e,
    random: seededRandom(41),
    dayOf: (at) => new Date(at).toISOString().slice(0, 10),
    taint: { state: () => 'clean', raise: vi.fn() },
    redactor: { containsSecret: () => false },
    appendBlock,
    approvals: { raise: vi.fn(), supersedeProposal: vi.fn() },
    policy: { resolveRole: () => null },
    net: { oneShot: vi.fn() },
    permit: async () => true,
  };
  return {
    d,
    appendBlock,
    query: h.input,
    draft: importNotes.bind(null, d),
    balance: () =>
      h.applyDelta.mock.calls.reduce((sum, args) => sum + Number(args[2].memory ?? 0), 0),
  };
}
