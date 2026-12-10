import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';

export { QuickSearch } from './components/QuickSearch';

export const searchFeature: FeatureManifest = {
  id: 'search',
  locales: { en, 'pt-BR': ptBR },
};
