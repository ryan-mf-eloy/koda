import type { ReactNode } from 'react';

export interface StepHeadingProps {
  title: ReactNode;
  description?: ReactNode;
}

export function StepHeading({ title, description }: StepHeadingProps) {
  return (
    <div className="mb-6 flex flex-col gap-1">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {description ? <p className="text-sm text-fg-muted">{description}</p> : null}
    </div>
  );
}
