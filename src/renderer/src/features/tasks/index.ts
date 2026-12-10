import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';

export const tasksFeature: FeatureManifest = {
  id: 'tasks',
  routes: routes,
  locales: { en, 'pt-BR': ptBR },
};
