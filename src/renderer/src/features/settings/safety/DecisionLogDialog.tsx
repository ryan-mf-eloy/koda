import { useState } from 'react';
import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Dialog, Timestamp, toast } from '@/design-system/primitives';
import { type OutputOf, useDataLayer, usePagedQuery } from '@/services';
import { translateMessage } from '@/shared/i18n/translate-message';
import { download } from '@/shared/lib/download';
import { useAgentRows } from '../lib/use-agent-rows';
import { decisionCsv } from './decision-csv';
import { GroupNotice } from './GroupNotice';

const TONE = { allow: 'success', ask: 'warning', deny: 'danger' } as const;

/** Saves every decision that Koda still has, from the first page on. */
function ExportLog() {
  const { t } = useTranslation('settings');
  const { cache } = useDataLayer();
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const { text, rows, truncated } = await decisionCsv(
        (cursor) =>
          cache.direct('guardrails.audit', cursor === undefined ? {} : { cursor }) as Promise<
            OutputOf<'guardrails.audit'>
          >,
      );
      const file = 'koda-decisions.csv';
      download(file, new Blob([text], { type: 'text/csv' }));
      toast({
        title: t('safety.log.exported', { file }),
        description: t(truncated ? 'safety.log.newest' : 'safety.log.rows', { count: rows }),
        tone: truncated ? 'warning' : 'success',
      });
    } catch {
      toast({ title: t('safety.log.exportFailed'), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={busy}
      icon={<Download strokeWidth={1.75} className="size-4" />}
      onClick={() => void save()}
    >
      {t('safety.log.export')}
    </Button>
  );
}

/** The newest decisions first: who asked for what, the answer, and why. */
export function DecisionLogDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('settings');
  const log = usePagedQuery('guardrails.audit', {});
  const agents = useAgentRows() ?? [];
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      size="lg"
      title={t('rows.decisionLog.label')}
      closeLabel={t('common:actions.close')}
      footer={log.items.length > 0 ? <ExportLog /> : undefined}
    >
      <GroupNotice query={log}>
        {log.items.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('safety.log.empty')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {log.items.map((row) => (
              <li key={row.id} className="flex flex-col gap-0.5 py-2">
                <div className="flex items-center gap-2 text-sm text-fg">
                  <Badge size="sm" dot tone={TONE[row.decision]}>
                    {t(`safety.log.decision.${row.decision}`)}
                  </Badge>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{row.toolName}</span>
                  <Timestamp date={row.at} className="text-xs" />
                </div>
                <p className="text-xs text-fg-muted">
                  {[
                    agents.find(({ id }) => id === row.agentId)?.view.name ??
                      t('safety.unknownAgent'),
                    row.unattended ? t('safety.log.unattended') : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {row.reasonCodes.length ? (
                  <p className="text-xs text-fg-secondary">
                    {row.reasonCodes
                      .map((code) => translateMessage({ key: `guardrails.reason.${code}` }))
                      .join(' ')}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {log.hasMore ? (
          <Button size="sm" variant="ghost" onClick={() => void log.fetchNext()}>
            {t('safety.more')}
          </Button>
        ) : null}
      </GroupNotice>
    </Dialog>
  );
}
