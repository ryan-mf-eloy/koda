import { FolderGit2, Hash } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, Field, Input, toast } from '@/design-system/primitives';
import { useCreateDialog, type CreateDialogKind } from '../lib/create-dialog-store';

/** "New channel" and "Add project" dialogs. */
export function CreateDialog() {
  const { t } = useTranslation('sidebar');
  const kind = useCreateDialog((state) => state.kind);
  const close = useCreateDialog((state) => state.close);
  return (
    <Dialog
      open={kind !== null}
      onOpenChange={(open) => !open && close()}
      size="sm"
      title={kind === 'project' ? t('dialog.projectTitle') : t('dialog.channelTitle')}
    >
      {kind ? <CreateForm key={kind} kind={kind} onDone={close} /> : null}
    </Dialog>
  );
}

function CreateForm({ kind, onDone }: { kind: CreateDialogKind; onDone: () => void }) {
  const { t } = useTranslation('sidebar');
  const [value, setValue] = useState('');
  const isChannel = kind === 'channel';
  const clean = isChannel
    ? value.trim().toLowerCase().replace(/\s+/g, '-').replace(/^#/, '')
    : value.trim();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!clean) return;
    if (isChannel) {
      toast({ title: t('dialog.channelCreated', { name: clean }), tone: 'success' });
    } else {
      const name = clean
        .replace(/\.git$/, '')
        .split(/[/:]/)
        .slice(-2)
        .join('/');
      toast({
        title: t('dialog.projectAdded', { name }),
        description: t('dialog.projectAddedHint'),
      });
    }
    onDone();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <p className="text-sm text-fg-muted">
        {isChannel ? t('dialog.channelDescription') : t('dialog.projectDescription')}
      </p>
      <Field label={isChannel ? t('dialog.channelName') : t('dialog.projectSource')}>
        <Input
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={isChannel ? t('dialog.channelPlaceholder') : t('dialog.projectPlaceholder')}
          className={isChannel ? undefined : 'font-mono'}
          leading={
            isChannel ? (
              <Hash strokeWidth={1.75} className="size-3.5" />
            ) : (
              <FolderGit2 strokeWidth={1.75} className="size-3.5" />
            )
          }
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
