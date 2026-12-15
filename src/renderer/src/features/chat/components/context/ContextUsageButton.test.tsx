import { fireEvent, render, screen } from '@testing-library/react';
import type { Conversation } from '@/domain';
import { TooltipProvider } from '@/design-system/primitives';
import { setDataLayerForTests } from '@/services/data/runtime';
import { createHarness } from '@/services/data/test-harness';
import { initI18n } from '@/shared/i18n';
import en from '../../i18n/en.json';
import ptBR from '../../i18n/pt-BR.json';
import { seedChat } from '../../store/chat-fixtures';
import { resetChatStore, useChatStore } from '../../store/chat-store';
import { ChatContext, type ChatContextValue } from '../chat-context';
import { ContextUsageButton } from './ContextUsageButton';

initI18n({ chat: { en, 'pt-BR': ptBR } }, 'en');

const conversation: Conversation = {
  id: 'c1',
  kind: 'channel',
  title: 'launch',
  agentIds: [],
  preview: '',
  updatedAt: '2026-12-10T10:00:00Z',
  unread: 0,
};

const context = (value: Partial<ChatContextValue> = {}): ChatContextValue => ({
  conversation,
  agents: [],
  members: [],
  agentById: () => undefined,
  commands: [],
  providers: [],
  files: [],
  agentHref: () => undefined,
  ...value,
});

const renderButton = (value?: Partial<ChatContextValue>) =>
  render(
    <TooltipProvider>
      <ChatContext value={context(value)}>
        <ContextUsageButton />
      </ChatContext>
    </TooltipProvider>,
  );

describe('ContextUsageButton', () => {
  afterEach(() => setDataLayerForTests(undefined));

  beforeEach(() => {
    resetChatStore();
    setDataLayerForTests(createHarness({ target: 'web' }).layer);
    seedChat('c1');
  });

  it('opens the full breakdown on click', () => {
    renderButton({
      contextUsage: {
        limitTokens: 1_000_000,
        autoCompactAt: 'auto',
        bufferTokens: 45_000,
        categories: [
          { id: 'messages', tokens: 400_000 },
          { id: 'system', tokens: 224_000 },
        ],
      },
    });
    const trigger = screen.getByRole('button', { name: /62% of context used · 624K of 1M/ });
    fireEvent.click(trigger);
    expect(screen.getByRole('heading', { name: 'Context' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Messages/ })).toBeInTheDocument();
    expect(screen.getByText('Auto-compact reserve')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Auto-compact' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Compact now' })).toBeInTheDocument();
  });

  it('still shows usage when the conversation has no snapshot', () => {
    renderButton();
    fireEvent.click(screen.getByRole('button', { name: /of context used/ }));
    expect(screen.getByRole('heading', { name: 'Context' })).toBeInTheDocument();
  });

  it('turning auto-compact off hides the threshold', () => {
    renderButton();
    fireEvent.click(screen.getByRole('button', { name: /of context used/ }));
    expect(screen.getByRole('combobox', { name: 'Compact at' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Auto-compact' }));
    expect(useChatStore.getState().chats.c1?.context.autoCompactAt).toBe('off');
    expect(screen.queryByRole('combobox', { name: 'Compact at' })).not.toBeInTheDocument();
  });
});
