import { modelRefsOverDb } from '../../agents';
import {
  createModelPolicy,
  type ModelPolicyModule,
  type PolicyDirectory,
} from '../../model-policy';
import type { ModelPolicyFacade } from '../routes/model-policy';
import type { Kernel } from './types';

/**
 * Step 6 of the M2 breakdown §2.5 (package C, L04 §5.8, §5.9): model-policy over the
 * `model_defaults` row. It is built before agents and the engine, which consume its `catalog`
 * (agents' `ModelCatalog`) and `modelCheck` (the engine's `ModelCheck`); the agents' model
 * references are read from their table through the agents module's `modelRefsOverDb`.
 *
 * `directory` is providers' `ProviderDirectory` (package B, step 5). Until B is composed it is
 * `null`: no model is known, so `setDefault`/`setFallback` refuse every model and agents and the
 * engine keep their M1 behaviour (status `unknown`, no availability check, crossing fails closed).
 */
export function buildModelPolicy(
  k: Kernel,
  deps: { directory: PolicyDirectory | null },
): ModelPolicyModule {
  return createModelPolicy({
    db: k.db,
    feed: k.feed,
    events: k.events,
    clock: k.clock,
    directory: deps.directory,
    agents: modelRefsOverDb(k.db),
  });
}

/** The `routes/model-policy.ts` facade over the module's service. */
export function modelPolicyFacade(module: ModelPolicyModule): ModelPolicyFacade {
  const { service } = module;
  return {
    defaults: () => service.defaults(),
    modelUsage: (input) => service.modelUsage(input),
    setDefault: (input, context) => service.setDefault(input, context.principal),
    setFallback: (input, context) => service.setFallback(input, context.principal),
    setDefaultEffort: (input, context) => service.setDefaultEffort(input, context.principal),
  };
}
