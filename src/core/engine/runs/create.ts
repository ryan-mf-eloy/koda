import { createCheckpointStore } from '../checkpoints/store';
import type { EngineRunsDeps } from './context';
import { createEngineCore } from './module';
import { createSessionsService } from './service';

/**
 * Builds the M3 half of the engine (package S): the core (log, projector, run state machine,
 * scheduler, writer, commands), its RPC service and the ports other modules consume.
 * `readConversation` is the conversations service's contract read (`conversations.get`'s row).
 */
export function createEngineRuns(deps: EngineRunsDeps & { readConversation(id: string): unknown }) {
  const core = createEngineCore(deps);
  return {
    service: createSessionsService(core, deps.readConversation),
    log: core.log,
    transitions: core.transitions,
    store: core.store,
    scheduler: core.scheduler,
    writer: core.writer,
    sessionEvents: core.toolEvents,
    liveFacts: core.liveFacts,
    runControl: core.runControl,
    registry: core.registry,
    checkpoints: createCheckpointStore(core.ctx),
    attachDriver: core.attachDriver,
  };
}

export type EngineRuns = ReturnType<typeof createEngineRuns>;
