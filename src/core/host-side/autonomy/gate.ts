import type { Clock } from '../../kernel';
import type { HeldInstall, ObservedStop } from './ports';
import type { AutonomyState } from './state';

/** Whether this host may fire an automation now (L24b §5.33, §5.22). Every answer defaults to no. */
export function createGate({ clock, state }: { clock: Clock; state: AutonomyState }) {
  /** A stop that the host made by itself. The desktop never takes it over (§4.8 rule 2). */
  function stopOf({ leaseUntil }: HeldInstall): ObservedStop | undefined {
    if (state.get('orphaned')) return 'orphan_stopped';
    return leaseUntil !== null && leaseUntil <= clock.now() ? 'lease_expired' : undefined;
  }
  return {
    stopOf,
    fires(automationId: string): boolean {
      if (state.get('enabled') !== true || state.quiesced()) return false;
      const install = state.install(automationId);
      return install?.desired === 'installed' && stopOf(install) === undefined;
    },
  };
}
export type Gate = ReturnType<typeof createGate>;
