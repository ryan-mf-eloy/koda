import { useTranslation } from 'react-i18next';
import { Button, Dialog, Skeleton } from '@/design-system/primitives';
import { useCommand, useQuery, type HostView } from '@/services';
import { translateMessage } from '@/shared/i18n/translate-message';

export interface ProxyCommandDialogProps {
  host: HostView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The program of `~/.ssh/config` that would run on this computer, in full, before it runs. */
export function ProxyCommandDialog({ host, open, onOpenChange }: ProxyCommandDialogProps) {
  const { t } = useTranslation('hosts');
  const id = host.id as `hst_${string}`;
  const { data, status } = useQuery('hosts.get', { id });
  const confirm = useCommand('hosts.confirmProxyCommand');
  const proxy = data?.proxyCommand;
  const allow = async () => {
    if (proxy && (await confirm.run({ id, sha256: proxy.sha256 }))) onOpenChange(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      busy={confirm.state === 'pending'}
      title={t('proxy.title', { name: host.name })}
      description={t('proxy.text')}
      closeLabel={t('common:actions.close')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common:actions.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={!proxy}
            loading={confirm.state === 'pending'}
            onClick={() => void allow()}
          >
            {t('proxy.allow')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {status === 'loading' ? <Skeleton lines={2} /> : null}
        {proxy ? (
          <p className="rounded-md bg-inset px-2 py-1.5 font-mono text-xs break-all whitespace-pre-wrap text-fg">
            {proxy.command}
          </p>
        ) : null}
        <p className="text-xs text-fg-muted">{t('proxy.again')}</p>
        {confirm.error ? (
          <p role="alert" className="text-xs text-danger">
            {translateMessage(confirm.error.messageRef)}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
