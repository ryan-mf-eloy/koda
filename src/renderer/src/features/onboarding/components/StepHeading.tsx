import type { ReactNode } from 'react';

export interface StepHeadingProps {
  title: ReactNode;
  description?: ReactNode;
}

/** Title + one line under it, shared by the inner steps. */
export function StepHeading({ title, description }: StepHeadingProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <h1 className="text-2xl font-semibold tracking-tight text-fg">{title}</h1>
      {description ? <p className="text-sm text-fg-muted">{description}</p> : null}
    </div>
  );
}
