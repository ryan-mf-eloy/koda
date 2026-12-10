import { Sparkles } from 'lucide-react';
import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';

export const onboardingFeature: FeatureManifest = {
  id: 'onboarding',
  fullscreenRoutes: routes,
  locales: { en, 'pt-BR': ptBR },
  commands: [
    {
      id: 'onboarding.welcome',
      titleKey: 'commands.welcome',
      group: 'navigation',
      icon: Sparkles,
      keywords: ['onboarding', 'tour', 'setup', 'intro', 'welcome'],
      run: ({ navigate }) => navigate('/welcome'),
    },
  ],
};
