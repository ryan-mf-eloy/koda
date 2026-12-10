import { concealMasked, looksLikeKey, maskKey } from './mask';
import { simulateConnectionTest, standInKey } from './connection';

describe('maskKey', () => {
  it('keeps the vendor prefix and the last four characters', () => {
    expect(maskKey('sk-ant-api03-abcdefghijklmnop4f2a')).toBe('sk-ant-…4f2a');
    expect(maskKey('sk-proj-abcdefghijklmnopqrstu9c1e')).toBe('sk-proj-…9c1e');
    expect(maskKey('sk-or-v1-0123456789abcdefe02d')).toBe('sk-or-…e02d');
    expect(maskKey('xai-0123456789abcdef77ab')).toBe('xai-…77ab');
  });

  it('shows only the tail for unknown formats', () => {
    expect(maskKey('  0123456789abcdefWXYZ ')).toBe('…WXYZ');
  });

  it('never echoes short secrets', () => {
    expect(maskKey('abc')).toBe('••••');
    expect(maskKey('abcdefgh')).toBe('••••••••');
  });

  it('conceals the masked form with dots for display', () => {
    expect(concealMasked('sk-ant-…4f2a')).toMatch(/^sk-ant-•+4f2a$/);
  });

  it('sanity-checks pasted keys', () => {
    expect(looksLikeKey('sk-ant-0123456789abcdef')).toBe(true);
    expect(looksLikeKey('short')).toBe(false);
    expect(looksLikeKey('sk-ant-0123 456789abcdef')).toBe(false);
  });
});

describe('connection simulation', () => {
  it('builds a stable stand-in with the same prefix and suffix', () => {
    const key = standInKey('sk-proj-…9c1e');
    expect(key).toMatch(/^sk-proj-[A-Za-z0-9]{32}9c1e$/);
    expect(standInKey('sk-proj-…9c1e')).toBe(key);
  });

  it('fails for providers in the error state until the key is replaced', () => {
    const provider = { id: 'openrouter', status: 'error', auth: 'api-key' } as const;
    expect(simulateConnectionTest(provider).ok).toBe(false);
    expect(simulateConnectionTest(provider, 'sk-or-v1-new-key-0000').ok).toBe(true);
  });
});
