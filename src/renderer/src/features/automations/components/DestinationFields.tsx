import { Inbox, MessageSquare, VolumeX } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Conversation } from '@/domain';
import { Field, SegmentedControl, Select } from '@/design-system/primitives';
import type { AutomationDraft, DestinationKind } from '../lib/draft';

export interface DestinationFieldsProps {
  value: AutomationDraft['destination'];
  conversations: Conversation[];
  onChange: (destination: AutomationDraft['destination']) => void;
}

const conversationLabel = (conversation: Conversation) =>
  conversation.kind === 'channel' ? `#${conversation.title}` : conversation.title;

/** Where results go: a conversation, the Inbox, or nowhere. */
export function DestinationFields({ value, conversations, onChange }: DestinationFieldsProps) {
  const { t } = useTranslation('automations');
  const id = useId();
  const choices = conversations.filter((item) => item.kind !== 'session');

  const setKind = (kind: DestinationKind) => {
    if (kind === 'conversation') {
      const current = choices.find((item) => item.id === value.conversationId) ?? choices[0];
      onChange({
        kind,
        conversationId: current?.id ?? value.conversationId,
        label: current ? conversationLabel(current) : value.label,
      });
    } else {
      onChange({ ...value, kind, label: kind === 'inbox' ? 'Inbox' : 'Silent' });
    }
  };

  return (
    <>
      <SegmentedControl<DestinationKind>
        aria-label={t('form.where')}
        value={value.kind}
        onValueChange={setKind}
        fullWidth
        options={[
          {
            value: 'conversation',
            label: t('form.conversation'),
            icon: <MessageSquare strokeWidth={1.75} />,
          },
          { value: 'inbox', label: t('form.inbox'), icon: <Inbox strokeWidth={1.75} /> },
          { value: 'none', label: t('form.none'), icon: <VolumeX strokeWidth={1.75} /> },
        ]}
      />
      {value.kind === 'conversation' ? (
        <Field label={t('form.conversationLabel')} htmlFor={id}>
          <Select
            id={id}
            value={value.conversationId}
            onValueChange={(conversationId) => {
              const conversation = choices.find((item) => item.id === conversationId);
              onChange({
                kind: 'conversation',
                conversationId,
                label: conversation ? conversationLabel(conversation) : conversationId,
              });
            }}
            options={choices.map((conversation) => ({
              value: conversation.id,
              label: conversationLabel(conversation),
              description: conversation.tag,
            }))}
          />
        </Field>
      ) : (
        <p className="text-xs text-fg-muted">
          {value.kind === 'inbox' ? t('form.inboxHint') : t('form.noneHint')}
        </p>
      )}
    </>
  );
}
