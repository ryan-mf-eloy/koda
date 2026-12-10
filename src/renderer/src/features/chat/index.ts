import { Hash, MessageSquare, SquarePen } from 'lucide-react';
import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';

export const chatFeature: FeatureManifest = {
  id: 'chat',
  routes: routes,
  locales: { en, 'pt-BR': ptBR },
  commands: [
    {
      id: 'chat.go',
      titleKey: 'commands.goToChat',
      group: 'navigation',
      icon: MessageSquare,
      keywords: ['chat', 'nova', 'messages', 'dm'],
      run: ({ navigate }) => navigate('/chat/dm-nova'),
    },
    {
      id: 'chat.launch',
      titleKey: 'commands.openLaunch',
      group: 'navigation',
      icon: Hash,
      keywords: ['channel', 'launch'],
      run: ({ navigate }) => navigate('/chat/launch'),
    },
    {
      id: 'chat.new',
      titleKey: 'commands.newChat',
      group: 'create',
      icon: SquarePen,
      keywords: ['chat', 'message', 'conversation'],
      run: ({ navigate }) => navigate('/chat/dm-nova'),
    },
  ],
};
