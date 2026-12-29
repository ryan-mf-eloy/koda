import type { WriteTx } from '../../db';
import type { EngineRuns, ExternalAuthority, ExternalDelivery } from '../../engine';
import type { CoveredSigning } from './covered';

/** Internal to verified bridge and automation producers. No renderer can supply this authority. */
export function buildExternalDelivery(
  runs: EngineRuns,
  signing: Pick<CoveredSigning, 'effective'>,
  registry: ExternalAuthority,
) {
  const authority: ExternalAuthority = {
    resolve(input) {
      const binding = registry.resolve(input);
      if (!binding) return null;
      if (input.kind === 'bridge' && binding.owner === true) return binding;
      const agent = signing.effective('agents', binding.agentId);
      return { ...binding, allowed: binding.allowed === true && agent?.perm_audience === 'anyone' };
    },
  };
  return {
    deliver: (input: ExternalDelivery, tx?: WriteTx) => runs.external.deliver(input, authority, tx),
    disconnect: runs.external.disconnect,
  };
}
