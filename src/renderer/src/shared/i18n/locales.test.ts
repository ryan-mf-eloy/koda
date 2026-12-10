import en from './locales/en.json';
import ptBR from './locales/pt-BR.json';

function keysOf(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    keysOf(child, prefix ? `${prefix}.${key}` : key),
  );
}

it('common namespace has the same keys in every locale', () => {
  expect(keysOf(ptBR).sort()).toEqual(keysOf(en).sort());
});
