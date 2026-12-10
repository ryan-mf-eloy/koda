import type { ThemePreference } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { ThemePreview as Preview } from './ThemePreview';

export interface ThemeCardProps {
  theme: ThemePreference;
  label: string;
  selected: boolean;
  onSelect: () => void;
}

/** Theme option with a live miniature. System shows both halves. */
export function ThemeCard({ theme, label, selected, onSelect }: ThemeCardProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className="group flex flex-col gap-2 text-left outline-none"
    >
      <span
        className={cn(
          'relative block h-20 overflow-hidden rounded-lg border transition-[border-color,box-shadow] duration-120 group-focus-visible:ring-2 group-focus-visible:ring-line-strong',
          selected
            ? 'border-fg/70 ring-1 ring-fg/40'
            : 'border-line group-hover:border-line-strong',
        )}
      >
        {theme === 'system' ? (
          <>
            <span className="absolute inset-0 [clip-path:inset(0_50%_0_0)]">
              <Preview theme="dark" />
            </span>
            <span className="absolute inset-0 [clip-path:inset(0_0_0_50%)]">
              <Preview theme="light" />
            </span>
          </>
        ) : (
          <Preview theme={theme} />
        )}
      </span>
      <span className={cn('text-sm', selected ? 'font-medium text-fg' : 'text-fg-secondary')}>
        {label}
      </span>
    </button>
  );
}
