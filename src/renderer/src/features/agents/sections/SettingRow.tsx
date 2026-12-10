import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

export interface SettingRowProps {
  title: ReactNode;
  description?: ReactNode;
  control: ReactNode;
  className?: string;
}

/** Label + description on the left, control on the right; min height 52px. */
export function SettingRow({ title, description, control, className }: SettingRowProps) {
  return (
    <div className={cn('flex min-h-13 items-center gap-4 px-4 py-2.5', className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm">{title}</span>
        {description ? <span className="text-xs text-fg-muted">{description}</span> : null}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}
