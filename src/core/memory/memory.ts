import type { ContextService } from '@koda/contracts/rpc/context-service';
import type { WriteTx } from '../db';
import { consolidation } from './consolidate';
import { createLibrary, importNotes, local } from './library';
import { clearAgent } from './mutations';
import type { MemoryDeps } from './ports';
import { resolveApproval } from './proposals';
import { memoryReader } from './recall';
import { snapshot } from './snapshot';
import { agentWrites } from './writes';

export function createMemory(d: MemoryDeps) {
  const jobs = consolidation(d);
  const service: ContextService<'memory'> = {
    ...createLibrary(d),
    ...d.embeddings.service,
    async consolidateNow({ agentId }, caller) {
      local(caller);
      return jobs.now(agentId);
    },
  };
  return {
    service,
    ...memoryReader(d),
    ...agentWrites(d),
    importNotes: importNotes.bind(null, d),
    resolveApproval: resolveApproval.bind(null, d),
    snapshot: snapshot.bind(null, d),
    deleteForAgent(tx: WriteTx, agentId: string) {
      clearAgent(d, tx, agentId, 'system');
    },
    start: jobs.start,
    close: jobs.close,
  };
}
