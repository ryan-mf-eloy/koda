import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton, Popover, PopoverClose, SearchInput } from '@/design-system/primitives';
import type { Message } from '@/domain';
import { useReducedMotion } from '@/shared/preferences';
import { messagePreview, messageText } from '../model';
import { revealMessage } from '../model';
import { useChatStore } from '../model';
import { useChat } from '../chat-context';

const EMPTY: Message[] = [];

/** Find a message in this conversation and jump to it. */
export function ConversationSearch() {
  const { t } = useTranslation('chat');
  const { conversation, agentById } = useChat();
  const reduced = useReducedMotion();
  const [query, setQuery] = useState('');
  const messages = useChatStore((state) => state.chats[conversation.id]?.messages ?? EMPTY);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return messages
      .filter((message) => messageText(message).toLowerCase().includes(q))
      .slice(-8)
      .reverse();
  }, [messages, query]);

  return (
    <Popover
      align="end"
      className="w-80 p-2"
      trigger={
        <IconButton label={t('header.search')}>
          <Search strokeWidth={1.75} />
        </IconButton>
      }
    >
      <SearchInput
        value={query}
        onValueChange={setQuery}
        placeholder={t('header.searchPlaceholder')}
        aria-label={t('header.search')}
        autoFocus
      />
      {query.trim() ? (
        <div className="mt-2 flex flex-col">
          {results.length === 0 ? (
            <p className="px-2 py-4 text-center text-sm text-fg-muted">
              {t('common:state.noResults')}
            </p>
          ) : (
            results.map((message) => (
              <PopoverClose asChild key={message.id}>
                <button
                  type="button"
                  onClick={() => revealMessage(message.id, reduced)}
                  className="flex flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-hover"
                >
                  <span className="text-xs font-medium text-fg-secondary">
                    {message.author.kind === 'agent'
                      ? agentById(message.author.agentId)?.name
                      : t('common:you')}
                  </span>
                  <span className="line-clamp-2 text-sm text-fg">
                    {messagePreview(message, 140)}
                  </span>
                </button>
              </PopoverClose>
            ))
          )}
        </div>
      ) : null}
    </Popover>
  );
}
