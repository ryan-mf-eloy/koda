import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';

export { StatusBar } from './components/StatusBar';

export const statusbarFeature: FeatureManifest = {
  id: 'statusbar',
  locales: { en, 'pt-BR': ptBR },
};
