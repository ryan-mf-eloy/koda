import i18next, { type Resource } from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Locale } from '@/domain';
import en from './locales/en.json';
import ptBR from './locales/pt-BR.json';

export const locales: { id: Locale; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'pt-BR', label: 'Português (Brasil)' },
];

export type LocaleBundle = Record<Locale, Record<string, unknown>>;

export const i18n = i18next.createInstance();

/**
 * Starts i18n with the shared `common` namespace plus one namespace per feature.
 * Features read their own strings with `useTranslation('<feature id>')`.
 */
export function initI18n(featureBundles: Record<string, LocaleBundle>, locale: Locale): void {
  const resources: Resource = { en: { common: en }, 'pt-BR': { common: ptBR } };
  for (const [namespace, bundle] of Object.entries(featureBundles)) {
    resources['en']![namespace] = bundle.en;
    resources['pt-BR']![namespace] = bundle['pt-BR'];
  }

  void i18n.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: 'en',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    returnNull: false,
  });
}
