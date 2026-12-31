import { afterEach, expect, it } from 'vitest';
import { i18n, initI18n } from '@/shared/i18n';
import { localeBundles } from './registry';

afterEach(() => initI18n(localeBundles, 'en'));

function textsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return Object.values(value as Record<string, unknown>).flatMap(textsOf);
}
const said = (locale: string) =>
  Object.values(i18n.getDataByLanguage(locale) ?? {}).flatMap(textsOf);

it('R5618: a phone calls the computer that runs Koda "your computer", in both languages', () => {
  initI18n(localeBundles, 'en', { phone: true });
  const english = said('en');
  const portuguese = said('pt-BR');
  // A session of the computer use is the only "this computer" that is no computer.
  expect(english.filter((text) => /this computer(?! session)/i.test(text))).toEqual([]);
  expect(portuguese.filter((text) => /[nd]?este computador/i.test(text))).toEqual([]);
  expect(english.filter((text) => /your computer/i.test(text)).length).toBeGreaterThan(80);
  // The article is never beside a word that takes it in.
  expect(portuguese.filter((text) => /\b(?:a|de|em|por) o seu computador/i.test(text))).toEqual([]);
  expect(i18n.t('remote:awake')).toBe('Devices reach Koda only while your computer is awake.');
  // What a person wrote stays as it is.
  expect(i18n.t('computer:card.desktop', { agent: 'this computer' })).toBe(
    'this computer · screen of your computer',
  );
});

it('R5618: the computer itself keeps its words', () => {
  initI18n(localeBundles, 'en');
  expect(i18n.t('remote:awake')).toBe('Devices reach Koda only while this computer is awake.');
  expect(said('pt-BR').some((text) => text.includes('neste computador'))).toBe(true);
});
