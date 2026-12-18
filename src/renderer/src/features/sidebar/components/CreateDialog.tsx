import { AddProjectDialog } from '@/features/code';
import { Hash } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, Field, Input, toast } from '@/design-system/primitives';
import { useCreateDialog } from '../lib/create-dialog-store';

/** "New channel" and "Add project" dialogs. */
export function CreateDialog() {
  const { t } = useTranslation('sidebar');
  const kind = useCreateDialog((state) => state.kind);
  const close = useCreateDialog((state) => state.close);
  if (kind === 'project') return <AddProjectDialog onClose={close} />;
  return (
    <Dialog
      open={kind !== null}
      onOpenChange={(open) => !open && close()}
      size="sm"
      title={t('dialog.channelTitle')}
    >
      {kind ? <CreateForm key={kind} onDone={close} /> : null}
    </Dialog>
  );
}

function CreateForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation('sidebar');
  const [value, setValue] = useState('');
  const clean = value.trim().toLowerCase().replace(/\s+/g, '-').replace(/^#/, '');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!clean) return;
    toast({ title: t('dialog.channelCreated', { name: clean }), tone: 'success' });
    onDone();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <p className="text-sm text-fg-muted">{t('dialog.channelDescription')}</p>
      <Field label={t('dialog.channelName')}>
        <Input
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={t('dialog.channelPlaceholder')}
          leading={<Hash strokeWidth={1.75} className="size-3.5" />}
        />
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          {t('common:actions.cancel')}
        </Button>
        <Button type="submit" variant="primary" disabled={!clean}>
          {t('common:actions.create')}
        </Button>
      </div>
    </form>
  );
}
