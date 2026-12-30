import type { AutonomyDeps } from './ports';
import { createClocks } from './clocks';
import { createFiring } from './firing';
import { createGate } from './gate';
import { createLending } from './lending';
import { createSet } from './set';
import { createAutonomyState } from './state';

export type { AutonomyDeps, HostFiring, ObservedStop, RefreshGrant } from './ports';
export { narrower } from './narrow';
export { refreshAtVendor } from './refresh';

/** A host that runs automations while its desktop is away (L24b §5.33). */
export function createHostAutonomy(deps: AutonomyDeps) {
  const { db, clock, vault } = deps;
  const state = createAutonomyState(db);
  const gate = createGate({ clock, state });
  const lending = createLending(deps);
  const clocks = createClocks(deps, { state, gate });
  const alive = db.conn.prepare('select status from runs where id = ?').pluck();
  let off = () => undefined as void;

  return {
    services: { set: createSet(deps, { state, clocks }) },
    firing: createFiring(deps, { state, gate, lend: lending.lend }),
    /** False for every automation that this host must not start now. */
    fires: gate.fires,
    /** What an install looks like when the host stopped it by itself. */
    stopOf(automationId: string) {
      const install = state.install(automationId);
      return install && gate.stopOf(install);
    },
    /** The installs were changed by a reconcile, so their desktop is here and leases are new. */
    reconciled(): void {
      state.set({ orphaned: false });
      clocks.look();
      deps.wake();
    },
    /** Installed automations keep this Core up (L24b §5.13). */
    staysUp: () =>
      state.get('enabled') === true &&
      state.installs().some(({ desired }) => desired !== 'removed'),
    /** Runs that a lease stopped and nobody went on with (`hello`). */
    paused: () => (state.get('leasePaused') ?? []).filter((id) => alive.get(id) === 'paused'),
    start() {
      off = vault.onPut(lending.retry);
      clocks.start();
      lending.retry();
    },
    stop() {
      off();
      clocks.stop();
    },
  };
}
export type HostAutonomy = ReturnType<typeof createHostAutonomy>;
