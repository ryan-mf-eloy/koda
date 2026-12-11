import errorsEn from './errors/en.json';
import errorsPtBR from './errors/pt-BR.json';
import { i18n, initI18n } from './index';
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

it('registers the errors namespace, keyed by error code, in every locale', () => {
  initI18n({}, 'pt-BR');
  expect(i18n.t('rpc.not_found', { ns: 'errors' })).toBe(errorsPtBR.rpc.not_found);
  expect(i18n.t('rpc.not_found', { ns: 'errors', lng: 'en' })).toBe(errorsEn.rpc.not_found);
});
