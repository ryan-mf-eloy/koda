import type { HostRecord } from '../record';
import type { KnownKey } from '../ssh-config';
import type { ShownKey } from './connection';

/**
 * The rules of L24b §5.3 for the key that a server shows. `record` means that the user's own `ssh`
 * trusts this key already.
 */
export type KeyVerdict = 'match' | 'record' | 'unknown' | 'mismatch';

export function judgeKey(
  stored: HostRecord['hostKey'],
  known: readonly KnownKey[],
  shown: ShownKey,
): KeyVerdict {
  const same = known.filter(({ blob }) => blob.equals(shown.blob));
  if (same.some(({ revoked }) => revoked)) return 'mismatch';
  if (stored && stored.confirmedAt !== null)
    return stored.sha256 === shown.sha256 ? 'match' : 'mismatch';
  if (same.length > 0) return 'record';
  // The user's `ssh` knows another key of this kind here, and would refuse this one too (R4636).
  return known.some(({ type, revoked }) => !revoked && type === shown.alg) ? 'mismatch' : 'unknown';
}

/** The kinds of key that the server is asked for first. */
export const knownKinds = (stored: HostRecord['hostKey'], known: readonly KnownKey[]): string[] =>
  stored && stored.confirmedAt !== null
    ? [stored.alg]
    : known.filter(({ revoked }) => !revoked).map(({ type }) => type);
