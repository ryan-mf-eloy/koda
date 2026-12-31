import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch } from '@/design-system/primitives';
import {
  active,
  detected,
  family,
  localTarget,
  needsReview,
  type Installation,
} from './installations';

interface RuntimeStatusProps {
  entry: Installation;
  name: string;
  labs: boolean;
  showFlag: boolean;
  disabled: boolean;
  onChange: (enabled: boolean) => void;
  /** The buttons of the row, before its switch. */
  children?: ReactNode;
}

export function RuntimeStatus({
  entry,
  name,
  labs,
  showFlag,
  disabled,
  onChange,
  children,
}: RuntimeStatusProps) {
  const { t } = useTranslation('providers');
  const enabled = active(entry);
  const custom = family(entry.kind) === 'acp';
  const needsTrust = needsReview(entry);
  // The list of a host stands under a heading of its own.
  const Name = entry.hostId === localTarget ? 'h4' : 'h5';
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <Name className="truncate font-medium">{name}</Name>
          <p className="text-xs text-fg-muted">
            {needsTrust
              ? t('runtime.untrusted')
              : !entry.installed
                ? t('runtime.missing')
                : entry.supported
                  ? t('runtime.installed')
                  : t('runtime.unsupported')}
            {entry.version && ' · ' + entry.version}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {children}
          {showFlag && (
            <Switch
              checked={enabled}
              disabled={disabled || (!enabled && (!detected(entry) || !entry.disclosureVersion))}
              aria-label={custom ? t('runtime.name.acp') : name}
              onCheckedChange={onChange}
            />
          )}
        </div>
      </div>
      {labs && enabled && entry.oneShot === false && (
        <p className="text-xs text-fg-muted">{t('runtime.degraded', { name })}</p>
      )}
      {!labs && !enabled && <p className="text-xs text-fg-muted">{t('runtime.labs')}</p>}
    </>
  );
}
