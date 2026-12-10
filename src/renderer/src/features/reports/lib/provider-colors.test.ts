import { providerColors } from './provider-colors';

describe('providerColors', () => {
  it('gives every provider a distinct colour, brand colours first', () => {
    const colors = providerColors([
      { id: 'anthropic', brand: 'anthropic' },
      { id: 'openai', brand: 'openai' },
      { id: 'xai', brand: 'xai' },
      { id: 'ollama', brand: 'ollama' },
    ]);
    expect(colors.size).toBe(4);
    expect(new Set(colors.values()).size).toBe(4);
    expect(colors.get('anthropic')).toMatch(/^#/);
  });
});
