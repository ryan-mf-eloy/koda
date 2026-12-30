import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, Skeleton } from '@/design-system/primitives';
import { useCommand, useQuery, type HostView } from '@/services';
import { translateMessage } from '@/shared/i18n/translate-message';

interface Key {
  alg: string;
  sha256: string;
}
function Fingerprint({ title, value }: { title: string; value: Key | undefined }) {
  const { t } = useTranslation('hosts');
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-lg border border-line bg-surface p-3">
      <h4 className="text-xs font-medium text-fg-muted">{title}</h4>
      <p className="text-xs text-fg-secondary">{value?.alg ?? t('facts.unknown')}</p>
      <p className="font-mono text-xs break-all text-fg">{value?.sha256 ?? '—'}</p>
    </div>
  );
}

export interface HostKeyDialogProps {
  host: HostView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * The key of a host, before anything is sent to it (L24b §5.3). A new key is compared with what the
 * host says of itself. A key that changed is a warning: both are shown, and trust is never the
 * button that has the focus.
 */
export function HostKeyDialog({ host, open, onOpenChange }: HostKeyDialogProps) {
  const { t } = useTranslation('hosts');
  const id = host.id as `hst_${string}`;
  const { data, status } = useQuery('hosts.get', { id });
  const trust = useCommand('hosts.trustKey');
  const old = data?.hostKey;
  const shown = data?.shownKey;
  const changed = old !== undefined && old.sha256 !== shown?.sha256;
  const accept = async () => {
    if (shown && (await trust.run({ id, sha256: shown.sha256 }))) onOpenChange(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size={changed ? 'lg' : 'md'}
      busy={trust.state === 'pending'}
      initialFocus="auto"
      title={
        changed ? (
          <span className="flex items-center gap-2 text-danger">
            <TriangleAlert aria-hidden strokeWidth={1.75} className="size-5 shrink-0" />
            {t('key.changedTitle', { name: host.name })}
          </span>
        ) : (
          t('key.newTitle', { name: host.name })
        )
      }
      description={t(changed ? 'key.changedText' : 'key.newText')}
      closeLabel={t('common:actions.close')}
      footer={
        <>
          <Button variant={changed ? 'primary' : 'ghost'} onClick={() => onOpenChange(false)}>
            {t(changed ? 'key.stayOut' : 'common:actions.cancel')}
          </Button>
          <Button
            variant={changed ? 'danger' : 'primary'}
            disabled={!shown}
            loading={trust.state === 'pending'}
            onClick={() => void accept()}
          >
            {t(changed ? 'key.trustChanged' : 'key.trustNew')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {status === 'loading' ? <Skeleton lines={2} /> : null}
        {data ? (
          <div className="flex flex-col gap-3 sm:flex-row">
            {changed ? <Fingerprint title={t('key.before')} value={old} /> : null}
            <Fingerprint title={t(changed ? 'key.now' : 'key.shown')} value={shown} />
          </div>
        ) : null}
        <p className="text-xs text-fg-muted">{t('key.compare')}</p>
        <p className="rounded-md bg-inset px-2 py-1.5 font-mono text-xs break-all text-fg-secondary">
          ssh-keygen -l -f /etc/ssh/ssh_host_ed25519_key.pub
        </p>
        {trust.error ? (
          <p role="alert" className="text-xs text-danger">
            {translateMessage(trust.error.messageRef)}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
