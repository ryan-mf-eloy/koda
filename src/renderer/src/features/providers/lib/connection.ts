import type { Provider } from '@/domain';
import { hashSeed } from '@/design-system/mascots';

export type ConnectionResult = { ok: true; latencyMs: number } | { ok: false; error: string };

/**
 * Simulated "Test connection". A provider in the error state keeps failing until its key is
 * replaced; a key containing "invalid" fails; everything else answers with a stable latency.
 */
export function simulateConnectionTest(
  provider: Pick<Provider, 'id' | 'status' | 'auth'>,
  newKey?: string,
): ConnectionResult {
  if (newKey !== undefined && /invalid|wrong/i.test(newKey)) {
    return { ok: false, error: '401 · Invalid API key' };
  }
  if (newKey === undefined && provider.status === 'error') {
    return { ok: false, error: '401 · Invalid API key' };
  }
  const base = provider.auth === 'local' ? 12 : 140;
  return {
    ok: true,
    latencyMs: base + (hashSeed(provider.id) % (provider.auth === 'local' ? 20 : 120)),
  };
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/**
 * The UI phase never holds real secrets: revealing a saved key shows a stable stand-in built from
 * its masked form (same prefix and last four characters).
 */
export function standInKey(masked: string): string {
  const [head = '', tail = ''] = masked.split('…');
  let seed = hashSeed(masked);
  let middle = '';
  for (let index = 0; index < 32; index += 1) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    middle += alphabet[seed % alphabet.length];
  }
  return `${head}${middle}${tail}`;
}
