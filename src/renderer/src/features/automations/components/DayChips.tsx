import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/cn';
import { weekdayName } from '../lib/schedule';

export interface DayChipsProps {
  value: number[];
  onChange: (days: number[]) => void;
  /** Weekly picks exactly one day. */
  single?: boolean;
  disabled?: boolean;
  id?: string;
}

/** Monday-first toggle chips for days of the week. */
export function DayChips({ value, onChange, single, disabled, id }: DayChipsProps) {
  const { i18n } = useTranslation('automations');
  const order = [1, 2, 3, 4, 5, 6, 0];
  const toggle = (day: number) => {
    if (single) onChange([day]);
    else onChange(value.includes(day) ? value.filter((item) => item !== day) : [...value, day]);
  };
  return (
    <div id={id} className="flex gap-1">
      {order.map((day) => {
        const on = value.includes(day);
        return (
          <button
            key={day}
            type="button"
            aria-pressed={on}
            aria-label={weekdayName(day, i18n.language)}
            disabled={disabled}
            onClick={() => toggle(day)}
            className={cn(
              'h-control-md w-10 rounded-md border text-xs font-medium capitalize outline-none',
              'transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-ring',
              'disabled:cursor-default',
              on
                ? 'border-transparent bg-accent text-accent-fg'
                : 'border-line text-fg-secondary enabled:hover:bg-hover',
              disabled && on && 'bg-selected text-fg',
              disabled && !on && 'text-fg-faint',
            )}
          >
            {weekdayName(day, i18n.language, 'short').replace('.', '').slice(0, 3)}
          </button>
        );
      })}
    </div>
  );
}
