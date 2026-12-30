import type { PolicySnapshotV1 } from '@koda/contracts/link/policy';
import { KodaError } from '../../kernel';
import { narrower } from './narrow';
import type { AutonomyDeps, SetAutonomy } from './ports';
import type { AutonomyState } from './state';

/**
 * `hostlink.autonomy.set` (L24b §3.2, §5.33). It is the first word of a desktop about what may run
 * here alone, so the policy is stored before anything is started or installed.
 */
export function createSet(
  deps: Pick<AutonomyDeps, 'vault' | 'killSwitch' | 'wake' | 'moreToSpend'>,
  { state, clocks }: { state: AutonomyState; clocks: { look(): void } },
): SetAutonomy {
  const { vault, killSwitch } = deps;

  /** An older snapshot does not take the place of the newer one. What it forbids still counts. */
  function hold(next: PolicySnapshotV1): PolicySnapshotV1 {
    const held = state.get('policy');
    return held && next.at < held.at ? narrower(held, next) : next;
  }

  return async (input) => {
    if (!input.enabled) {
      if (state.installs().length) throw new KodaError('host.installs_remain');
      vault.wipe();
      state.clear();
      clocks.look();
      return { ok: true, vaultKey: 'present' };
    }
    const policy = hold(input.policy);
    // Before the policy: a host that stops in between is stopped, and not only half told.
    if (policy.killSwitch && !killSwitch.isEngaged()) await killSwitch.engage();
    state.set({
      ...{ policy, orphanAfterMs: input.orphanAfterMs, envelope: input.envelope },
      ...{ webhookBind: input.webhookBind ?? null, enabled: true },
    });
    const vaultKey = vault.enable({ rotate: input.rotateKey === true });
    clocks.look();
    deps.moreToSpend();
    deps.wake();
    return { ok: true, vaultKey };
  };
}
