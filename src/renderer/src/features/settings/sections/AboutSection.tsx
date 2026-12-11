import { CircleCheck, Heart, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Mascot } from '@/design-system/mascots';
import { Button, Skeleton } from '@/design-system/primitives';
import { services, useCoreInfo, useResource } from '@/services';
import { useSettingsSearch } from '../lib/search-context';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { ExternalLink } from '../components/ExternalLink';

type UpdateState = 'idle' | 'checking' | 'current';

const REPO = 'https://github.com/koda-app/koda';

export function AboutSection() {
  const { t } = useTranslation('settings');
  const search = useSettingsSearch();
  const status = useResource(() => services.session.status(), []);
  const core = useCoreInfo();
  const [update, setUpdate] = useState<UpdateState>('idle');

  useEffect(() => {
    if (update !== 'checking') return;
    const timer = window.setTimeout(() => setUpdate('current'), 1400);
    return () => window.clearTimeout(timer);
  }, [update]);

  return (
    <>
      {search.matches === null ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-line bg-surface px-6 py-8 text-center">
          <Mascot
            spec={{ seed: 'nova', shape: 'diamond', hue: 'tangerine', accessory: 'none' }}
            mood="idle"
            size="2xl"
          />
          <div className="flex flex-col gap-1">
            <h3 className="text-2xl font-semibold tracking-tight text-fg">Koda</h3>
            <p className="text-sm text-fg-muted">{t('common:app.tagline')}</p>
          </div>
          {core.status === 'ready' ? (
            <span
              data-testid="core-info"
              className="rounded-full border border-line px-2.5 py-0.5 font-mono text-xs text-fg-secondary"
            >
              {t('about.coreVersion', {
                version: core.info.coreVersion,
                contract: core.info.contractVersion,
              })}
            </span>
          ) : core.status === 'error' ? (
            <span className="font-mono text-xs text-fg-muted">{t('about.coreUnavailable')}</span>
          ) : core.status === 'unavailable' && status.status === 'ready' ? (
            <span className="rounded-full border border-line px-2.5 py-0.5 font-mono text-xs text-fg-secondary">
              {t('about.version', { version: status.data.version })}
            </span>
          ) : (
            <Skeleton className="h-5 w-24" />
          )}
          <p className="flex items-center gap-1.5 text-xs text-fg-muted">
            <Heart strokeWidth={1.75} className="size-3.5 text-danger" />
            {t('about.openSource')}
          </p>
        </div>
      ) : null}

      <SettingGroup id="updates">
        <SettingRow
          id="checkUpdates"
          description={
            <p className="flex items-center gap-1.5 text-xs text-fg-muted">
              {update === 'current' ? (
                <>
                  <CircleCheck strokeWidth={1.75} className="size-3.5 text-success" />
                  {t('about.upToDate', { version: status.data?.version ?? '' })}
                </>
              ) : update === 'checking' ? (
                t('about.checking')
              ) : (
                t('rows.checkUpdates.description')
              )}
            </p>
          }
        >
          <Button
            size="md"
            variant="secondary"
            loading={update === 'checking'}
            icon={<RefreshCw strokeWidth={1.75} className="size-4" />}
            onClick={() => setUpdate('checking')}
          >
            {t('actions.checkUpdates')}
          </Button>
        </SettingRow>
        <SettingRow id="changelog">
          <ExternalLink href={`${REPO}/releases`} label={t('actions.open')} />
        </SettingRow>
        <SettingRow id="licenses">
          <ExternalLink href={`${REPO}/blob/main/LICENSE`} label={t('actions.view')} />
        </SettingRow>
        <SettingRow id="github">
          <ExternalLink href={REPO} label="koda-app/koda" />
        </SettingRow>
      </SettingGroup>
    </>
  );
}
