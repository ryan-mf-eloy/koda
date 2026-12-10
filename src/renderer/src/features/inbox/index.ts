import { CheckCheck, Inbox } from 'lucide-react';
import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';
import { useInboxStore } from './store';

export { KindGlyph } from './components/KindGlyph';

export const inboxFeature: FeatureManifest = {
  id: 'inbox',
  routes: routes,
  locales: { en, 'pt-BR': ptBR },
  commands: [
    {
      id: 'inbox.go',
      titleKey: 'commands.goTo',
      group: 'navigation',
      icon: Inbox,
      keywords: ['notifications', 'decisions', 'mentions'],
      run: ({ navigate }) => navigate('/inbox'),
    },
    {
      id: 'inbox.mark-all-read',
      titleKey: 'commands.markAllRead',
      group: 'actions',
      icon: CheckCheck,
      keywords: ['inbox', 'clear', 'read'],
      run: () => {
        const store = useInboxStore.getState();
        store.setFilter('all');
        store.markAllRead();
      },
    },
  ],
};
