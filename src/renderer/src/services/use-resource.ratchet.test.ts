import { describe, expect, it } from 'vitest';
import ratchet from './use-resource.ratchet.json';

// Every renderer source file, as text (Vite glob, so the count needs no file-system access).
const sources = import.meta.glob<string>('../**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const NEEDLE = ['useResource', '('].join('');

function callSites(): number {
  let count = 0;
  for (const text of Object.values(sources)) count += text.split(NEEDLE).length - 1;
  return count;
}

describe('useResource ratchet (L30 §5.9)', () => {
  it('L30 AC 20: the useResource( call-site count never exceeds the recorded baseline', () => {
    const count = callSites();
    expect(count).toBeGreaterThan(0);
    // Lower the baseline in the same change when a migration removes call sites.
    expect(count).toBeLessThanOrEqual(ratchet.callSites);
  });
});
