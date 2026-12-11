import { RoleSchema } from '@koda/contracts/entities/model';
import type { ModelDefaults } from '@koda/contracts/entities/model';
import type {
  DefaultsAccessLoader,
  ModelChoice,
  PolicyDirectory,
  PolicyModelCatalog,
  PolicyModelCheck,
} from './ports';
import { endpointsCross, isCrossingHop } from './reach';
import { chain, type ResolveDeps } from './resolve';
import { isAvailable } from './service';

/**
 * What model-policy offers other modules' ports: the agents' `ModelCatalog` (L10 §6 `modelStatus`,
 * §5.1 availability, the crossing of `agents.update`'s `accessFor`), the engine's `ModelCheck`
 * (L06 §3 `model.unavailable`) and the `providers.setDefault` access row.
 */

export function createCatalog(deps: ResolveDeps & { dir: PolicyDirectory }): PolicyModelCatalog {
  const { dir } = deps;
  return {
    status(providerId, modelId) {
      const model = dir.model(modelId);
      // A model the user disabled cannot be called (§5.8): shown like one no longer listed.
      if (!model?.available || !model.enabled || model.connectionId !== providerId) {
        return 'missing';
      }
      return dir.connection(providerId)?.status === 'connected' ? 'ok' : 'provider-disconnected';
    },
    isModelAvailable: (modelId, providerId) => isAvailable(dir, modelId, providerId),
    defaultChat() {
      const model = chain(deps, 'chat');
      return model ? { providerId: model.connectionId, modelId: model.id } : null;
    },
    crosses(from: ModelChoice, to: ModelChoice) {
      // No current model, or the patch clears it: no call moves anywhere (L10 §3.2).
      if (from.providerId === null || from.modelId === null) return false;
      if (to.providerId === null || to.modelId === null) return false;
      return endpointsCross(
        dir,
        { connectionId: from.providerId, credentialId: from.credentialId },
        { connectionId: to.providerId, credentialId: to.credentialId },
      );
    },
  };
}

export function createModelCheck(dir: PolicyDirectory): PolicyModelCheck {
  return {
    isAvailable: (modelId, connectionId) => isAvailable(dir, modelId, connectionId),
    hasConnection: (connectionId) => dir.connection(connectionId) !== undefined,
  };
}

/**
 * `providers.setDefault`'s `DefaultsAccessRow` (contract `setDefaultAccess`): whether going from
 * the role's stored default to `input.modelId` is a crossing hop. `false` with no stored default or
 * a cleared role; `undefined` (fails closed) for an input that names no role.
 */
export function createAccessLoader(
  dir: PolicyDirectory | null,
  defaults: () => ModelDefaults,
): DefaultsAccessLoader {
  return {
    load(input) {
      const fields = typeof input === 'object' && input !== null ? input : {};
      const role = RoleSchema.safeParse('role' in fields ? fields.role : undefined);
      if (!role.success) return undefined;
      const target = 'modelId' in fields ? fields.modelId : undefined;
      if (target !== null && typeof target !== 'string') return undefined;
      const current = defaults()[role.data];
      if (current === null || target === null) return { crosses: false };
      return { crosses: isCrossingHop(dir, { modelId: current }, { modelId: target }) };
    },
  };
}
