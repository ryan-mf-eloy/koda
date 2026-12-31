import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import { useQuery, type HostOwedView } from '@/services';
import { SettingGroup } from '../../components/SettingGroup';
import { AbandonDialog } from './AbandonDialog';
import { OwedFacts } from './OwedFacts';

/** Hosts where something of Koda is left, with the way out when nobody reaches them (L24b §5.23). */
export function OwedHosts() {
  const { t } = useTranslation('hosts');
  const { data } = useQuery('hosts.owed', {});
  const [asked, setAsked] = useState<HostOwedView>();
  if (!data?.length && !asked) return null;
  return (
    <SettingGroup id="owedHosts" description={t('owed.text')}>
      <ul className="flex flex-col divide-y divide-line">
        {(data ?? []).map((owed) => (
          <li
            key={owed.hostId}
            aria-label={owed.name}
            className="flex flex-col items-start gap-2 py-3"
          >
            <p className="text-sm text-fg">{owed.name}</p>
            <OwedFacts owed={owed} />
            {owed.reachable && !owed.cleanupError ? null : (
              <Button size="sm" variant="ghost" onClick={() => setAsked(owed)}>
                {t('owed.abandon', { name: owed.name })}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {asked ? (
        <AbandonDialog
          key={asked.hostId}
          id={asked.hostId}
          name={asked.name}
          onClose={() => setAsked(undefined)}
        />
      ) : null}
    </SettingGroup>
  );
}
