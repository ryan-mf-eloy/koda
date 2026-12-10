import { Hash, MessageSquare, SquarePen } from 'lucide-react';
import { openQuickSearch } from '@/features/search';
import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';

export {
  ContextUsagePanel,
  type ContextUsagePanelProps,
} from './components/context/ContextUsagePanel';
export {
  summarizeContext,
  formatTokenCount,
  type ContextSummary,
  type ContextState,
} from './lib/context-usage';

export { splitMentions, type MentionSegment, type MentionTarget } from './lib/mentions';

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
      keywords: ['chat', 'message', 'conversation', 'talk'],
      shortcut: ['mod', 'N'],
      run: () => openQuickSearch('new-chat'),
    },
  ],
};
