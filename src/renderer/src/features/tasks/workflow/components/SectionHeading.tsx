import type { ReactNode } from 'react';

export interface SectionHeadingProps {
  id: string;
  title: ReactNode;
  hint?: ReactNode;
  /** Leading mark (brand logo, mascot). */
  icon?: ReactNode;
  /** Small controls on the right. */
  actions?: ReactNode;
}

/** Quiet heading above a card of rows: muted title, one-line hint, actions on the right. */
export function SectionHeading({ id, title, hint, icon, actions }: SectionHeadingProps) {
  return (
    <div className="flex items-end gap-3 px-1">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 id={id} className="flex items-center gap-1.5 text-xs font-medium text-fg-secondary">
          {icon}
          {title}
        </h2>
        {hint ? <p className="text-xs text-fg-muted">{hint}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
    </div>
  );
}
