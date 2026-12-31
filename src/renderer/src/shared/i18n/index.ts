import i18next, { type Resource } from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Locale } from '@/domain';
import errorsEn from './errors/en.json';
import errorsPtBR from './errors/pt-BR.json';
import en from './locales/en.json';
import ptBR from './locales/pt-BR.json';
import { phoneWords } from './phone-words';

export const locales: { id: Locale; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'pt-BR', label: 'Português (Brasil)' },
];

export type LocaleBundle = Record<Locale, Record<string, unknown>>;

export const i18n = i18next.createInstance();

/**
 * Starts i18n with the shared `common` and `errors` namespaces plus one namespace per feature.
 * Features read their own strings with `useTranslation('<feature id>')`; a `KodaError` message key
 * (its code, L00 §4.5) is read from `errors`.
 */
export function initI18n(
  featureBundles: Record<string, LocaleBundle>,
  locale: Locale,
  /** The app of a phone names the computer that runs Koda in other words. */
  { phone = false }: { phone?: boolean } = {},
): void {
  const texts: Record<Locale, Record<string, unknown>> = {
    en: { common: en, errors: errorsEn },
    'pt-BR': { common: ptBR, errors: errorsPtBR },
  };
  for (const [namespace, bundle] of Object.entries(featureBundles)) {
    texts.en[namespace] = bundle.en;
    texts['pt-BR'][namespace] = bundle['pt-BR'];
  }
  const resources = (
    phone ? { en: phoneWords(texts.en, 'en'), 'pt-BR': phoneWords(texts['pt-BR'], 'pt-BR') } : texts
  ) as Resource;

  void i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: 'en',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    returnNull: false,
  });
}
