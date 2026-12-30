import { KodaError } from '../../kernel';
import type { HostBoxes } from '../ports';

/**
 * A Windows host has no sandbox (L09 §5.10), so nothing here confines a command. What a command
 * changed cannot be told either: every time that NTFS keeps of a file can be set back by a program
 * of the same user. The Core is told so, and never that nothing changed.
 */
export function createWindowsBoxes(): HostBoxes {
  const unavailable = () =>
    Promise.reject(
      new KodaError('guardrail.denied', { params: { reason: 'sandbox_unavailable' } }),
    );
  return {
    noted: (_id, command) => command,
    confined: unavailable,
    relay: () => Promise.resolve(false),
    door: unavailable,
    said: () => Promise.resolve({ refused: false, failed: false, blocked: false }),
    changed: () =>
      Promise.reject(new KodaError('guardrail.scope_race', { detail: 'a Windows host' })),
  };
}
