import { fireEvent, render, screen } from '@testing-library/react';
import type { Conversation, Model, Provider } from '@/domain';
import { initI18n } from '@/shared/i18n';
import en from '../../i18n/en.json';
import ptBR from '../../i18n/pt-BR.json';
import { ChatContext, type ChatContextValue } from '../chat-context';
import { ModelPicker } from './ModelPicker';

initI18n({ chat: { en, 'pt-BR': ptBR } }, 'en');

const conversation: Conversation = {
  id: 'c1',
  kind: 'dm',
  title: 'Nova',
  agentIds: [],
  preview: '',
  updatedAt: '2026-12-10T10:00:00Z',
  unread: 0,
};

const model = (id: string, name: string): Model => ({
  id,
  providerId: 'anthropic',
  name,
  slug: id,
  contextWindow: 200_000,
  inputPricePerMTok: 3,
  outputPricePerMTok: 15,
  capabilities: [],
  enabled: true,
  tier: 'balanced',
  efforts: [],
  available: true,
  profileSource: 'catalogue',
  kind: 'chat',
});

const providers: Provider[] = [
  {
    id: 'anthropic',
    brand: 'anthropic',
    name: 'Anthropic',
    description: '',
    status: 'connected',
    auth: 'api-key',
    usage: [],
    credentials: [],
    usageState: 'not-applicable',
    enabled: true,
    removable: false,
    maxInFlight: 4,
    maxConcurrentRuns: 4,
    models: [model('claude-sonnet', 'Sonnet'), model('claude-opus', 'Opus')],
  },
];

const context: ChatContextValue = {
  conversation,
  agents: [],
  members: [],
  agentById: () => undefined,
  commands: [],
  providers,
  files: [],
  agentHref: () => undefined,
};

const renderPicker = () => {
  const onModelChange = vi.fn();
  const onEffortChange = vi.fn();
  render(
    <ChatContext value={context}>
      <ModelPicker
        modelId="claude-sonnet"
        effort="high"
        onModelChange={onModelChange}
        onEffortChange={onEffortChange}
      />
    </ChatContext>,
  );
  return { onModelChange, onEffortChange };
};

describe('ModelPicker', () => {
  it('R5795: the button keeps the name of the model; what runs it is in the list', () => {
    const [provider] = providers;
    const [first] = provider!.models;
    Object.assign(first!, { runtime: 'claude-cli' });
    renderPicker();
    const trigger = screen.getByRole('combobox', { name: 'Model' });
    const via = /runtime\.via|via Claude Code/;
    expect(trigger).not.toHaveTextContent(via);
    fireEvent.click(trigger);
    expect(screen.getAllByRole('option')[0]).toHaveTextContent(via);
    Object.assign(first!, { runtime: undefined });
  });

  it('shows the model and the effort pill on the button', () => {
    renderPicker();
    const trigger = screen.getByRole('combobox', { name: 'Model' });
    expect(trigger).toHaveTextContent('Sonnet');
    expect(trigger.querySelector('[data-effort="high"]')).toHaveTextContent('High');
  });

  it('changes the model and the effort from the popover', () => {
    const { onModelChange, onEffortChange } = renderPicker();
    fireEvent.click(screen.getByRole('combobox', { name: 'Model' }));
    const slider = screen.getByRole('slider', { name: 'Effort' });
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(onEffortChange).toHaveBeenCalledWith('max');
    fireEvent.click(screen.getByText('Opus'));
    expect(onModelChange).toHaveBeenCalledWith('claude-opus');
  });
});
