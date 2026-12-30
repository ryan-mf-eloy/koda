import { useTranslation } from 'react-i18next';
import { RadioGroup } from '@/design-system/primitives';
import type { RemoteReach } from '@/services';
import { SettingRow } from '../components/SettingRow';

/** The ways in, from the closest to the widest. */
const REACHES: readonly RemoteReach[] = ['local', 'tailscale', 'tunnel', 'lan', 'relay'];

export interface ReachRowProps {
  /** What is picked now, also when it still needs an address. */
  value: RemoteReach;
  /** The pick is not in use yet: its address comes first. */
  waiting: boolean;
  onPick: (reach: RemoteReach) => void;
}

/** How devices get to this computer. Each way says what it asks for and what it risks. */
export function ReachRow({ value, waiting, onPick }: ReachRowProps) {
  const { t } = useTranslation('settings');
  return (
    <SettingRow
      id="remoteReach"
      below={
        <div className="flex flex-col gap-2">
          <RadioGroup
            aria-label={t('rows.remoteReach.label')}
            value={value}
            onValueChange={onPick}
            options={REACHES.map((reach) => ({
              value: reach,
              label: t(`remoteAccess.reach.${reach}`),
              description: t(`remoteAccess.reachNote.${reach}`),
            }))}
          />
          {waiting ? (
            <p role="status" className="text-xs text-warning">
              {t(`remoteAccess.needs.${value}`)}
            </p>
          ) : null}
          {value === 'tunnel' || value === 'relay' ? (
            <p role="note" className="text-xs text-warning">
              {t('remoteAccess.risk')} {value === 'relay' ? t('remoteAccess.riskRelay') : null}
            </p>
          ) : null}
        </div>
      }
    />
  );
}
