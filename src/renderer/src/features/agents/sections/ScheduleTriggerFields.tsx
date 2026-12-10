import { CalendarClock, CircleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { cronPresets, isValidCron } from '../lib/cron';
import { useDescribeCron } from '../common/use-describe-cron';

export interface ScheduleTriggerFieldsProps {
  cron: string;
  onChange: (cron: string) => void;
  error?: string;
}

/** Preset chips, a custom cron input and a live human-readable echo. */
export function ScheduleTriggerFields({ cron, onChange, error }: ScheduleTriggerFieldsProps) {
  const { t } = useTranslation('agents');
  const describe = useDescribeCron();
  const valid = isValidCron(cron);
  const sentence = describe(cron);
  const preset = cronPresets.find((item) => item.cron === cron.trim());

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('routines.presets')}>
        {cronPresets.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={preset?.id === item.id}
            onClick={() => onChange(item.cron)}
            className={cn(
              'h-control-sm rounded-full border px-2.5 text-xs transition-colors duration-(--duration-fast)',
              preset?.id === item.id
                ? 'border-line-strong bg-selected text-fg'
                : 'border-line text-fg-secondary hover:bg-hover',
            )}
          >
            {t(`routines.preset.${item.id}`)}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-secondary">{t('routines.cron')}</span>
        <Input
          value={cron}
          invalid={Boolean(error) || !valid}
          spellCheck={false}
          className="font-mono"
          onChange={(event) => onChange(event.target.value)}
          aria-describedby="cron-echo"
        />
      </label>
      <p
        id="cron-echo"
        aria-live="polite"
        className={cn('flex items-center gap-2 text-sm', valid ? 'text-fg' : 'text-danger')}
      >
        {valid ? (
          <CalendarClock strokeWidth={1.75} className="size-4 text-info" />
        ) : (
          <CircleAlert strokeWidth={1.75} className="size-4" />
        )}
        {sentence}
      </p>
      <p className="text-xs text-fg-muted">{t('routines.cronHelp')}</p>
    </div>
  );
}
