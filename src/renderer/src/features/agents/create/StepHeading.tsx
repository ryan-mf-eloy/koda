import { useEffect, useRef, type ReactNode } from 'react';

export interface StepHeadingProps {
  title: ReactNode;
  description?: ReactNode;
}

/**
 * Title of a creation step. When the step arrives after the focused control went away (Generate,
 * a template), focus moves here so keyboard and screen reader users keep their place.
 */
export function StepHeading({ title, description }: StepHeadingProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const active = document.activeElement;
    if (!active || active === document.body) heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="mb-6 flex flex-col gap-1">
      <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">
        {title}
      </h2>
      {description ? <p className="text-sm text-fg-muted">{description}</p> : null}
    </div>
  );
}
