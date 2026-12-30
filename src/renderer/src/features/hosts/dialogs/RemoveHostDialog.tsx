import { useTranslation } from 'react-i18next';
import { Button, Dialog, toast } from '@/design-system/primitives';
import { useCommand, useQuery, type HostView } from '@/services';
import { translateMessage } from '@/shared/i18n/translate-message';
import { LastSync } from '../components/LastSync';

export interface RemoveHostDialogProps {
  host: HostView;
  what: 'archive' | 'forget';
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Deletes what Koda left on a host. "Remove" takes the host out of the list too (L24b §5.23). */
export function RemoveHostDialog({ host, what, open, onOpenChange }: RemoveHostDialogProps) {
  const { t } = useTranslation('hosts');
  const archive = useCommand('hosts.archive');
  const forget = useCommand('hosts.forget');
  const command = what === 'archive' ? archive : forget;
  const { name } = host;
  const owed = useQuery('hosts.owed', { id: host.id as `hst_${string}` }, { enabled: open })
    .data?.[0];
  const confirm = async () => {
    const id = host.id as `hst_${string}`;
    const done =
      what === 'archive'
        ? await archive.run({ id }).then((value) => value && { owed: value.cleanup === 'pending' })
        : await forget.run({ id }).then((value) => value && { owed: value.unreachable });
    if (!done) return;
    toast({
      tone: done.owed ? 'warning' : 'success',
      title: t(done.owed ? `remove.${what}Owed` : `remove.${what}Done`, { name }),
    });
    onOpenChange(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      busy={command.state === 'pending'}
      title={t(`remove.${what}Title`, { name })}
      description={t(`remove.${what}Text`)}
      closeLabel={t('common:actions.close')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common:actions.cancel')}
          </Button>
          <Button
            variant="danger"
            loading={command.state === 'pending'}
            onClick={() => void confirm()}
          >
            {t(`remove.${what}`)}
          </Button>
        </>
      }
    >
      {owed ? <LastSync at={owed.lastSyncAt} /> : null}
      {command.error ? (
        <p role="alert" className="text-xs text-danger">
          {translateMessage(command.error.messageRef)}
        </p>
      ) : null}
    </Dialog>
  );
}
