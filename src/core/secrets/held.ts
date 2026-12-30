import type { SecretRef } from '@koda/contracts/entities/vault';
import { KodaError } from '../kernel';
import type { HeldSecrets, SecretInfo, SecretRedactor, SecretStore } from './ports';

/**
 * The credentials that a desktop lent to the runs of a host Core (L24b §5.10). They are in the
 * memory of this process and nowhere else, one share for each run, so the end of one run takes
 * nothing from another. A host has no secrets of its own: every read goes to a share.
 */
export function createHeldSecrets(redactor: SecretRedactor): HeldSecrets & {
  store: Pick<SecretStore, 'resolve' | 'resolveForSpawn'>;
  info: SecretInfo;
} {
  const runs = new Map<string, Map<string, string>>();
  const listeners = new Set<(runId: string) => void>();
  const scope = (runId: string) => `run:${runId}`;

  const read = (ref: string) => {
    // The newest share of a reference is the one that was refreshed last.
    for (const share of [...runs.values()].reverse()) {
      const value = share.get(ref);
      if (value !== undefined) return value;
    }
    return undefined;
  };
  const resolve = (ref: SecretRef) => {
    const value = read(ref);
    if (value === undefined) throw new KodaError('host.credential_expired');
    return value;
  };

  return {
    lend(runId, values) {
      const share = new Map(runs.get(runId));
      for (const { ref, value } of values) share.set(ref, value);
      runs.delete(runId);
      runs.set(runId, share);
      redactor.prime(scope(runId), [...share.values()], 'credential');
      for (const listener of listeners) listener(runId);
    },
    has: (runId, ref) => runs.get(runId)?.has(ref) === true,
    drop(runId) {
      if (runs.delete(runId)) redactor.release(scope(runId));
    },
    onLent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    store: {
      resolve,
      resolveForSpawn(refs, { childId }) {
        const env = Object.fromEntries(
          Object.entries(refs).map(([name, ref]) => [name, resolve(ref)]),
        );
        redactor.prime(`child:${childId}`, Object.values(env));
        return env;
      },
    },
    info: {
      hint: () => null,
      health: (secretId) => (read(`secret://${secretId}`) === undefined ? 'locked' : 'ok'),
      onUnlocked: (fn) => {
        const listener = () => fn();
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  };
}
