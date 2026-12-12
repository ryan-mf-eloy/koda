import type { ToolsFacade } from '../../tools';
import { notImplemented, type Implementer } from './shared';

export type { ToolsFacade };

/**
 * Packages T and U (L08 M3): `tools.*`, `toolCalls.*`, `shellJobs.*` (T, served by the tools
 * module's facade) and `toolInputs.answer` (U, still the `rpc.not_found` stub).
 */
export function toolsRoutes(os: Implementer, tools: ToolsFacade | undefined) {
  const t = tools?.tools;
  const c = tools?.toolCalls;
  const j = tools?.shellJobs;
  return {
    tools: {
      list: os.tools.list.handler(t ? ({ input }) => t.list(input) : notImplemented('tools.list')),
      get: os.tools.get.handler(t ? ({ input }) => t.get(input.name) : notImplemented('tools.get')),
      forSession: os.tools.forSession.handler(
        t ? ({ input }) => t.forSession(input.sessionId) : notImplemented('tools.forSession'),
      ),
      setOverride: os.tools.setOverride.handler(
        t
          ? ({ input }) =>
              t.setOverride({
                name: input.name,
                enabled: input.enabled,
                classes: input.classes,
                deferred: input.deferred,
              })
          : notImplemented('tools.setOverride'),
      ),
    },
    toolCalls: {
      get: os.toolCalls.get.handler(
        c ? ({ input }) => c.get(input.stepId) : notImplemented('toolCalls.get'),
      ),
      output: os.toolCalls.output.handler(
        c
          ? ({ input }) => c.output(input.stepId, input.offset, input.limit)
          : notImplemented('toolCalls.output'),
      ),
    },
    shellJobs: {
      list: os.shellJobs.list.handler(
        j ? ({ input }) => j.list(input.sessionId, input.cursor) : notImplemented('shellJobs.list'),
      ),
      kill: os.shellJobs.kill.handler(
        j ? ({ input }) => j.kill(input.jobId) : notImplemented('shellJobs.kill'),
      ),
      output: j
        ? os.shellJobs.output.handler(async function* ({ input, signal }) {
            yield* j.output(input.jobId, input.after, signal ?? new AbortController().signal);
          })
        : os.shellJobs.output.handler(notImplemented('shellJobs.output')),
    },
    toolInputs: {
      answer: os.toolInputs.answer.handler(notImplemented('toolInputs.answer')),
    },
  };
}
