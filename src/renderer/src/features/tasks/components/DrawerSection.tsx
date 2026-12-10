import type { ReactNode } from 'react';

export interface DrawerSectionProps {
  title: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
}

/** A titled block inside the task drawer. */
export function DrawerSection({ title, meta, children }: DrawerSectionProps) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 text-xs font-medium text-fg-muted">
        {title}
        {meta ? <span className="font-normal text-fg-faint tabular">{meta}</span> : null}
      </h3>
      {children}
    </section>
  );
}
