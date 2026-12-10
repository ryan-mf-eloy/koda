import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';

export { Sidebar } from './components/Sidebar';

export const sidebarFeature: FeatureManifest = {
  id: 'sidebar',
  locales: { en, 'pt-BR': ptBR },
};
