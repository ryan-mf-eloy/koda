import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ConfirmDialog, Switch } from '@/design-system/primitives';
import { useCommand, useConnection, useQuery, useStream, type OutputOf } from '@/services';
import { formatBytes, formatNumber } from '@/shared/lib/format';
import { translateMessage } from '@/shared/i18n/translate-message';
import type { RuntimeEvent } from '../../lib/mcp-stream';
import { McpQueryState } from './McpQueryState';

type Runtime = OutputOf<'mcp.listRuntimes'>[number];

function Progress({ jobId, finish }: { jobId: string; finish: () => void }) {
  const { t, i18n } = useTranslation('integrations');
  const [event, setEvent] = useState<RuntimeEvent>();
  const [ended, setEnded] = useState(false);
  useStream('mcp.runtimeJob', { jobId }, (frame) => {
    if (frame.type === 'end' && frame.reason !== 'shutdown') {
      setEnded(true);
      finish();
    }
    if (frame.type !== 'items') return;
    const last = frame.items.at(-1) as RuntimeEvent | undefined;
    if (!last) return;
    setEvent(last);
    if (last.done || last.error) finish();
  });
  if (event?.error) return <p role="alert">{translateMessage(event.error.message)}</p>;
  if (ended && !event?.done) return <p role="status">{t('mcpManage.ended')}</p>;
  return (
    <p role="status">
      {event
        ? t('mcpManage.step-' + event.step) + ' · ' + formatNumber(event.pct, i18n.language) + '%'
        : t('mcpManage.step-download')}
    </p>
  );
}

interface ConfirmationProps {
  item: Runtime;
  confirm?: 'remove' | 'install';
  close: () => void;
  apply: () => Promise<void>;
}
function RuntimeConfirmation({ item, confirm, close, apply }: ConfirmationProps) {
  const { t, i18n } = useTranslation('integrations');
  const { kind, pinned, bytes, directory, url } = item;
  const name = t('mcpManage.' + kind);
  const label = t('mcpManage.install', { name });
  return (
    <ConfirmDialog
      open={!!confirm}
      onOpenChange={(open) => !open && close()}
      title={confirm === 'install' ? label : t('mcpManage.remove', { name })}
      description={
        confirm === 'install' ? (
          <span className="flex flex-col gap-1 wrap-anywhere">
            <span>
              {pinned} · {bytes && formatBytes(bytes, i18n.language)}
            </span>
            <span>{url}</span>
            <span>{directory}</span>
            <span>{t('mcpManage.installHint')}</span>
          </span>
        ) : (
          t('mcpManage.removeHint')
        )
      }
      tone={confirm === 'install' ? 'neutral' : 'danger'}
      confirmLabel={t(confirm === 'install' ? 'common:actions.confirm' : 'common:actions.remove')}
      cancelLabel={t('common:actions.cancel')}
      onConfirm={apply}
    />
  );
}
interface RowProps {
  item: Runtime;
  refresh: () => Promise<void>;
}
function RuntimeRow({ item, refresh }: RowProps) {
  const { t } = useTranslation('integrations');
  const { capabilities, state } = useConnection();
  const install = useCommand('mcp.installRuntime');
  const remove = useCommand('mcp.removeRuntime');
  const [confirm, setConfirm] = useState<'remove' | 'install'>();
  const [job, setJob] = useState('');
  const [busy, setBusy] = useState(false);
  const [stopped, setStopped] = useState<string[]>([]);
  const { kind, pinned, url, directory, bytes } = item;
  const name = t('mcpManage.' + kind);
  const managed = item.source === 'managed' || item.consentedMajor !== undefined;
  const disabled = busy || state !== 'ready';
  const label = t('mcpManage.install', { name });
  const error = install.error ?? remove.error;
  const supported = !capabilities || capabilities.has('mcp.runtimeJob');
  async function apply() {
    setJob('');
    setStopped([]);
    if (confirm === 'install') {
      const response = await install.run({ kind });
      if (response) {
        setBusy(true);
        setJob(response.jobId);
      }
    } else if (confirm === 'remove') {
      const response = await remove.run({ kind });
      if (response) {
        setStopped(response.stoppedServers);
        await refresh();
      }
    }
  }
  function finish() {
    setBusy(false);
    void refresh();
  }
  return (
    <div className="flex flex-col gap-2 py-3 wrap-anywhere">
      <p>
        <strong>
          {name} {item.version}
        </strong>{' '}
        · {t('mcpManage.source-' + item.source)}
      </p>
      {item.path && <code>{item.path}</code>}
      <p className="text-xs text-fg-muted">
        {t('mcpManage.pin')} · {pinned}
      </p>
      {error && <p role="alert">{translateMessage(error.messageRef)}</p>}
      {job && <Progress jobId={job} key={job} finish={finish} />}
      {stopped.length > 0 && (
        <p>
          {t('mcpManage.stopped')} · {stopped.join(', ')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {url && bytes && directory && supported ? (
          <Button size="sm" disabled={disabled} onClick={() => setConfirm('install')}>
            {label}
          </Button>
        ) : (
          <p>{t('mcpManage.unavailable')}</p>
        )}
        {managed && (
          <Button
            size="sm"
            variant="danger"
            disabled={disabled}
            onClick={() => setConfirm('remove')}
          >
            {t('common:actions.remove')}
          </Button>
        )}
      </div>
      <RuntimeConfirmation
        item={item}
        confirm={confirm}
        close={() => setConfirm(undefined)}
        apply={apply}
      />
    </div>
  );
}

function Preference() {
  const { t } = useTranslation('integrations');
  const settings = useQuery('settings.all', {});
  const command = useCommand('settings.set');
  const key = 'mcp.runtime.preferManaged';
  const value = settings.data?.workspace[key];
  if (settings.status !== 'ready') return <McpQueryState query={settings} />;
  return typeof value === 'boolean' ? (
    <Switch
      label={t('mcpManage.preferManaged')}
      checked={value}
      disabled={command.state === 'pending'}
      onCheckedChange={(next) => void command.run({ key, value: next })}
    />
  ) : null;
}
export function McpRuntimes() {
  const { t } = useTranslation('integrations');
  const runtimes = useQuery('mcp.listRuntimes', {});
  if (runtimes.status !== 'ready' || !runtimes.data) return <McpQueryState query={runtimes} />;
  return (
    <section className="flex flex-col gap-3 text-sm">
      <h3 className="font-medium">{t('mcpManage.runtime')}</h3>
      <Preference />
      {!runtimes.data.length && <p>{t('mcpManage.unavailable')}</p>}
      <div className="divide-y divide-line">
        {runtimes.data.map((item) => (
          <RuntimeRow key={item.kind} item={item} refresh={runtimes.refetch} />
        ))}
      </div>
    </section>
  );
}
