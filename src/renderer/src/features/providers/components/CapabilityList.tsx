import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/cn';
import { capabilities, type Capability } from '../lib/models';
import { capabilityIcons } from './CapabilityGlyphs';

export interface CapabilityListProps {
  value: Capability[];
}

/** Capabilities as labelled chips; missing ones are dimmed. */
export function CapabilityList({ value }: CapabilityListProps) {
  const { t } = useTranslation('providers');
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-fg-secondary">{t('drawer.capabilities')}</h3>
      <ul className="grid grid-cols-3 gap-1.5">
        {capabilities.map((capability) => {
          const Icon = capabilityIcons[capability];
          const has = value.includes(capability);
          return (
            <li
              key={capability}
              className={cn(
                'flex h-control-lg items-center gap-2 rounded-md border px-2 text-sm',
                has ? 'border-line bg-surface text-fg' : 'border-dashed border-line text-fg-faint',
              )}
            >
              <Icon strokeWidth={1.75} className="size-3.5 shrink-0" />
              <span className={cn('truncate', !has && 'line-through')}>
                {t(`capability.${capability}`)}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
