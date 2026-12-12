import type { Principal } from '@koda/contracts/principal';
import type { KodaInputs, KodaOutputs } from '@koda/contracts/rpc';
import { notImplemented, type Implementer, type MaybePromise } from './shared';

/** Package U (L08 §3.2): answers an `ask_user` / `request_decision` request (`core/tools/ui`). */
export interface ToolInputsFacade {
  answer(
    input: KodaInputs['toolInputs']['answer'],
    principal: Principal,
  ): MaybePromise<KodaOutputs['toolInputs']['answer']>;
}

/**
 * Packages T and U (L08 M3): `tools.*`, `toolCalls.*`, `shellJobs.*` (T) and `toolInputs.answer`
 * (U), served by `core/tools`. Frozen as `rpc.not_found` stubs; the packages add their facade and
 * the `ModuleFacades` entry in `router.ts`.
 */
export function toolsRoutes(os: Implementer, toolInputs: ToolInputsFacade | undefined) {
  return {
    tools: {
      list: os.tools.list.handler(notImplemented('tools.list')),
      get: os.tools.get.handler(notImplemented('tools.get')),
      forSession: os.tools.forSession.handler(notImplemented('tools.forSession')),
      setOverride: os.tools.setOverride.handler(notImplemented('tools.setOverride')),
    },
    toolCalls: {
      get: os.toolCalls.get.handler(notImplemented('toolCalls.get')),
      output: os.toolCalls.output.handler(notImplemented('toolCalls.output')),
    },
    shellJobs: {
      list: os.shellJobs.list.handler(notImplemented('shellJobs.list')),
      kill: os.shellJobs.kill.handler(notImplemented('shellJobs.kill')),
      output: os.shellJobs.output.handler(notImplemented('shellJobs.output')),
    },
    toolInputs: {
      answer: os.toolInputs.answer.handler(
        toolInputs
          ? ({ input, context }) => toolInputs.answer(input, context.principal)
          : notImplemented('toolInputs.answer'),
      ),
    },
  };
}
