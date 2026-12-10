import { AudioLines, Brain, Code2, Eye, Wrench, Zap, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Tooltip } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { capabilities, type Capability } from '../lib/models';

export const capabilityIcons: Record<Capability, LucideIcon> = {
  vision: Eye,
  tools: Wrench,
  reasoning: Brain,
  audio: AudioLines,
  code: Code2,
  fast: Zap,
};

export interface CapabilityGlyphsProps {
  value: Capability[];
  /** Show every capability, dimming the missing ones, so columns line up. */
  aligned?: boolean;
  className?: string;
}

/** Row of small capability icons, each with a tooltip. */
export function CapabilityGlyphs({ value, aligned = true, className }: CapabilityGlyphsProps) {
  const { t } = useTranslation('providers');
  const list = aligned ? capabilities : capabilities.filter((item) => value.includes(item));
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      {list.map((capability) => {
        const Icon = capabilityIcons[capability];
        const has = value.includes(capability);
        const label = t(`capability.${capability}`);
        return (
          <Tooltip
            key={capability}
            content={has ? label : t('capability.missing', { name: label })}
          >
            <span
              role="img"
              aria-label={has ? label : undefined}
              aria-hidden={has ? undefined : true}
              className={cn(
                'inline-flex size-5 items-center justify-center rounded-xs',
                has ? 'text-fg-secondary' : 'text-fg-faint opacity-40',
              )}
            >
              <Icon strokeWidth={1.75} className="size-3.5" />
            </span>
          </Tooltip>
        );
      })}
    </span>
  );
}
