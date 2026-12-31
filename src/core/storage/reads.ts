import * as z from 'zod';
import type { ReadDefinition } from '../db';

/** The checks of the whole file, which run in a reader thread (L02 §5.3). */

export type IntegrityCheck = 'quick_check' | 'integrity_check' | 'foreign_key_check';

/**
 * L02 §5.9 checks: `quick_check`, or `integrity_check` and `foreign_key_check` when `full`. Returns
 * the first check that fails, or `null`. A corrupt file that cannot even be read counts as failing.
 */
export const integrityRead: ReadDefinition<{ full: boolean }, IntegrityCheck | null> = {
  name: 'storage.integrity',
  wholeFile: true,
  input: z.strictObject({ full: z.boolean() }),
  run({ conn, check }, { full }) {
    const whole = passes(() => conn.pragma(full ? 'integrity_check' : 'quick_check', ONE) === 'ok');
    if (!whole) return full ? 'integrity_check' : 'quick_check';
    if (!full) return null;
    check();
    return passes(() => (conn.pragma('foreign_key_check') as unknown[]).length === 0)
      ? null
      : 'foreign_key_check';
  },
};

const ONE = { simple: true } as const;

function passes(test: () => boolean): boolean {
  try {
    return test();
  } catch {
    return false;
  }
}

export const STORAGE_READS = [integrityRead];
