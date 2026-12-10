import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent } from '@/domain';
import { Meter } from '@/design-system/primitives';
import { formatBytes } from '@/shared/lib/format';
import { storageStatus, usageRatio } from '../lib/storage';
import { PanelSection } from './PanelSection';

export interface HomeStorageLineProps {
  agent: Agent;
}

/** "2.1 GB of 5 GB" with a thin meter; links to the Storage section. */
export function HomeStorageLine({ agent }: HomeStorageLineProps) {
  const { t } = useTranslation('agents');
  const { storage } = agent;
  const ratio = usageRatio(storage);
  const status = storageStatus(storage);
  const text =
    storage.limitBytes === null
      ? t('storage.usedUnlimited', { used: formatBytes(storage.usedBytes) })
      : t('storage.usedOf', {
          used: formatBytes(Math.min(storage.usedBytes, storage.limitBytes)),
          limit: formatBytes(storage.limitBytes),
        });
  return (
    <PanelSection
      title={t('sections.storage')}
      action={
        <Link
          to={`/agents/${agent.id}?section=storage`}
          className="text-xs text-fg-muted hover:text-fg"
        >
          {t('storage.manage')}
        </Link>
      }
    >
      <div className="flex flex-col gap-1.5 px-2">
        <span className="flex items-baseline justify-between gap-2 text-sm">
          <span className="tabular">{text}</span>
          {status !== 'ok' ? (
            <span className={status === 'full' ? 'text-xs text-danger' : 'text-xs text-warning'}>
              {t(`storage.status.${status}`)}
            </span>
          ) : null}
        </span>
        {ratio !== null ? <Meter value={ratio} warnAt={0.8} criticalAt={1} /> : null}
      </div>
    </PanelSection>
  );
}
