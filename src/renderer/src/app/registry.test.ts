import { features } from './registry';

/** Flattens nested translation objects into dotted keys. */
function keysOf(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    keysOf(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe('feature registry', () => {
  it('has unique feature ids', () => {
    const ids = features.map((feature) => feature.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(features.map((feature) => [feature.id, feature] as const))(
    '%s has the same keys in every locale',
    (_id, feature) => {
      expect(keysOf(feature.locales['pt-BR']).sort()).toEqual(keysOf(feature.locales.en).sort());
    },
  );
});
