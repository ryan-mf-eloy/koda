import { Archive, Eraser, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button, ConfirmDialog, toast } from '@/design-system/primitives';
import { runCommand } from '@/services';
import { knownMemoryCount } from '../lib/counts';
import { useDraft } from '../store/draft-context';
import { DeleteAgentDialog } from './DeleteAgentDialog';
import { SectionFrame } from './SectionFrame';

function DangerRow({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <div className="flex min-h-16 items-center gap-4 px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs text-fg-muted">{description}</span>
      </div>
      {action}
    </div>
  );
}

export function DangerSection() {
  const { t } = useTranslation('agents');
  const navigate = useNavigate();
  const draft = useDraft((state) => state.draft);
  const set = useDraft((state) => state.set);
  const memoryCount = knownMemoryCount(draft.memory);
  const [dialog, setDialog] = useState<'reset' | 'archive' | 'delete' | null>(null);

  return (
    <SectionFrame section="danger">
      <div className="divide-y divide-danger-line rounded-lg border border-danger-line">
        <DangerRow
          title={t('danger.reset')}
          description={
            memoryCount === null
              ? t('danger.resetHintUnknown')
              : t('danger.resetHint', { count: memoryCount })
          }
          action={
            <Button
              variant="outline"
              icon={<Eraser strokeWidth={1.75} />}
              disabled={draft.memory.length === 0}
              onClick={() => setDialog('reset')}
            >
              {t('danger.resetAction')}
            </Button>
          }
        />
        <DangerRow
          title={t('danger.archive')}
          description={t('danger.archiveHint')}
          action={
            <Button
              variant="outline"
              icon={<Archive strokeWidth={1.75} />}
              onClick={() => setDialog('archive')}
            >
              {t('danger.archiveAction')}
            </Button>
          }
        />
        <DangerRow
          title={t('danger.delete')}
          description={t('danger.deleteHint')}
          action={
            <Button
              variant="danger"
              icon={<Trash2 strokeWidth={1.75} />}
              onClick={() => setDialog('delete')}
            >
              {t('danger.deleteAction')}
            </Button>
          }
        />
      </div>
      <ConfirmDialog
        open={dialog === 'reset'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('danger.resetConfirm', { name: draft.name })}
        description={
          memoryCount === null
            ? t('danger.resetConfirmHintUnknown')
            : t('danger.resetConfirmHint', { count: memoryCount })
        }
        confirmLabel={t('danger.resetAction')}
        cancelLabel={t('common:actions.cancel')}
        onConfirm={() => {
          set('memory', []);
          toast({ title: t('danger.resetDone'), description: t('danger.saveToApply') });
        }}
      />
      <ConfirmDialog
        open={dialog === 'archive'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('danger.archiveConfirm', { name: draft.name })}
        description={t('danger.archiveConfirmHint')}
        confirmLabel={t('danger.archiveAction')}
        cancelLabel={t('common:actions.cancel')}
        tone="neutral"
        onConfirm={() => {
          // `agents.archive` (L10 §4.1); a refusal (lead of a channel, busy) is toasted for us.
          void runCommand('agents.archive', { id: draft.coreId }).then(
            () => {
              toast({ title: t('danger.archived', { name: draft.name }) });
              void navigate('/agents');
            },
            () => undefined,
          );
        }}
      />
      <DeleteAgentDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => !open && setDialog(null)}
      />
    </SectionFrame>
  );
}
