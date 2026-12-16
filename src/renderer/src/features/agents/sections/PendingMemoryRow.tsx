import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import { runCommand, type OutputOf } from '@/services';
import { Retry } from '../common/Retry';

type Decision = 'accept' | 'reject';

export function PendingMemoryRow({
  entry,
  refresh,
}: {
  entry: OutputOf<'memory.list'>['items'][number];
  refresh: () => void;
}) {
  const { t } = useTranslation('agents');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const approvalId = entry.source === 'import' ? undefined : entry.provenance?.approvalId;
  const actionable = entry.source === 'import' || !!approvalId;
  const review = async (action: Decision) => {
    if (!actionable || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      if (approvalId)
        await runCommand('approvals.answer', {
          approvalId,
          answer: action === 'accept' ? 'allow-once' : 'deny',
        });
      else if (entry.source === 'import')
        await runCommand('memory.reviewImported', { ids: [entry.id], action });
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  return (
    <li className="p-3">
      <strong>{entry.title}</strong>
      <p className="whitespace-pre-wrap">{entry.content}</p>
      <Button size="sm" disabled={!actionable || saving} onClick={() => void review('accept')}>
        {t('recall.accept')}
      </Button>
      <Button size="sm" disabled={!actionable || saving} onClick={() => void review('reject')}>
        {t('recall.reject')}
      </Button>
      {(!actionable || failed) && <Retry retry={refresh} />}
    </li>
  );
}
