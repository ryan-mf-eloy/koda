import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Checkbox, Dialog } from '@/design-system/primitives';
import { rewindTo, type RestoreConflict } from '../model';

interface RewindDialogProps {
  conversationId: string;
  messageId: string;
  close: () => void;
}

function FileReview({ conflict }: { conflict: RestoreConflict }) {
  const { t } = useTranslation('chat');
  const { count, shown, paths } = conflict;
  return (
    <div role="alert" className="flex flex-col gap-2">
      <p>{t(count && conflict.digest ? 'toolbar.restoreReview' : 'toolbar.restoreChanged')}</p>
      {paths ? (
        <pre className="max-h-44 overflow-y-auto rounded-md bg-surface p-2 text-xs break-all whitespace-pre-wrap">
          {paths}
        </pre>
      ) : null}
      {shown < count ? <p>{t('toolbar.restorePartial', { count, shown })}</p> : null}
    </div>
  );
}

/** Force is a separate, single-use decision on the exact files the Core just reviewed. */
export function RewindDialog({ conversationId, messageId, close }: RewindDialogProps) {
  const { t } = useTranslation('chat');
  const [restore, setRestore] = useState(false);
  const [conflict, setConflict] = useState<RestoreConflict>();
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const overwrite = conflict?.digest && conflict.count > 0 ? conflict : undefined;
  const label = overwrite
    ? 'toolbar.overwriteConfirm'
    : restore
      ? 'toolbar.restoreConfirm'
      : 'toolbar.rewind';

  const submit = async () => {
    if (pending || (overwrite && !confirmed)) return;
    setPending(true);
    try {
      const result = await rewindTo(
        conversationId,
        messageId,
        restore ? 'restore' : 'keep',
        overwrite?.digest,
      );
      setConfirmed(false);
      if (result && !('conflict' in result)) close();
      else setConflict(result?.conflict);
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => !next && !pending && close()}
      hideClose={pending}
      closeLabel={t('common:actions.close')}
      title={t('toolbar.rewindTitle')}
      description={t('toolbar.rewindDescription')}
      bodyClassName="flex flex-col gap-3"
      footer={
        <>
          <Button disabled={pending} onClick={close}>
            {t('common:actions.cancel')}
          </Button>
          <Button
            variant={restore ? 'danger' : 'primary'}
            disabled={Boolean(overwrite) && !confirmed}
            loading={pending}
            onClick={() => void submit()}
          >
            {t(label)}
          </Button>
        </>
      }
    >
      <Checkbox
        label={t('toolbar.restoreFiles')}
        description={t('toolbar.restoreDescription')}
        checked={restore}
        disabled={pending}
        onCheckedChange={(checked) => {
          setRestore(checked === true);
          setConfirmed(false);
          setConflict(undefined);
        }}
      />
      {conflict ? <FileReview conflict={conflict} /> : null}
      {overwrite ? (
        <Checkbox
          label={t('toolbar.overwrite', { count: overwrite.count })}
          checked={confirmed}
          disabled={pending}
          onCheckedChange={(checked) => setConfirmed(checked === true)}
        />
      ) : null}
    </Dialog>
  );
}
