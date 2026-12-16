import { useTranslation } from 'react-i18next';
import { toast } from '@/design-system/primitives';
import { exportConversation } from './model';
import { useChat } from './chat-context';

export function useExportConversation() {
  const { conversation } = useChat();
  const { t } = useTranslation('chat');
  return async () => {
    const path = await exportConversation(conversation.id);
    if (path) toast({ title: t('header.exportedTo', { path }), tone: 'success' });
    return !!path;
  };
}
