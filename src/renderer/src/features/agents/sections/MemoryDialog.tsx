import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MemoryEntry } from '@/domain';
import { Button, Dialog, Field, Input, Select, Textarea } from '@/design-system/primitives';
import { memoryKinds } from '../lib/memory';

export interface MemoryDialogProps {
  /** Entry to edit, or null to add a new one. */
  entry: MemoryEntry | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (entry: MemoryEntry) => void;
}

export function MemoryDialog({ entry, open, onOpenChange, onSave }: MemoryDialogProps) {
  const { t } = useTranslation('agents');
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={entry ? t('memory.editTitle') : t('memory.addTitle')}
      description={t('memory.dialogHint')}
      closeLabel={t('common:actions.close')}
    >
      {open ? (
        <MemoryForm
          key={entry?.id ?? 'new'}
          entry={entry}
          onCancel={() => onOpenChange(false)}
          onSave={(next) => {
            onSave(next);
            onOpenChange(false);
          }}
        />
      ) : null}
    </Dialog>
  );
}

function MemoryForm({
  entry,
  onCancel,
  onSave,
}: {
  entry: MemoryEntry | null;
  onCancel: () => void;
  onSave: (entry: MemoryEntry) => void;
}) {
  const { t } = useTranslation('agents');
  const [title, setTitle] = useState(entry?.title ?? '');
  const [content, setContent] = useState(entry?.content ?? '');
  const [kind, setKind] = useState<MemoryEntry['kind']>(entry?.kind ?? 'fact');
  const valid = title.trim().length > 0 && content.trim().length > 0;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        onSave({
          id: entry?.id ?? `mem-${Date.now().toString(36)}`,
          title: title.trim(),
          content: content.trim(),
          kind,
          source: entry?.source ?? 'user',
          pinned: entry?.pinned,
          updatedAt: new Date().toISOString(),
        });
      }}
    >
      <Field label={t('memory.titleLabel')}>
        <Input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={t('memory.titlePlaceholder')}
        />
      </Field>
      <Field label={t('memory.contentLabel')}>
        <Textarea
          autoGrow
          minRows={3}
          value={content}
          onChange={(event) => setContent(event.target.value)}
          placeholder={t('memory.contentPlaceholder')}
        />
      </Field>
      <Field label={t('memory.kindLabel')}>
        <Select
          value={kind}
          onValueChange={setKind}
          options={memoryKinds.map((value) => ({ value, label: t(`memory.kinds.${value}`) }))}
        />
      </Field>
      <div className="-mx-5 mt-1 flex justify-end gap-2 border-t border-line px-5 pt-3">
        <Button variant="ghost" onClick={onCancel}>
          {t('common:actions.cancel')}
        </Button>
        <Button type="submit" variant="primary" disabled={!valid}>
          {t('common:actions.save')}
        </Button>
      </div>
    </form>
  );
}
