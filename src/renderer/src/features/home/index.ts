import { conceptIcons } from '@/design-system/icons';
import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';

export const homeFeature: FeatureManifest = {
  id: 'home',
  routes: routes,
  locales: { en, 'pt-BR': ptBR },
  commands: [
    {
      id: 'home.go',
      titleKey: 'commands.go',
      group: 'navigation',
      icon: conceptIcons.home,
      keywords: ['home', 'start', 'summary', 'overview', 'dashboard', 'início', 'resumo'],
      run: ({ navigate }) => navigate('/home'),
    },
  ],
};
