import type { ReactNode } from 'react';

export interface FormSectionProps {
  step: number;
  title: ReactNode;
  children: ReactNode;
}

/** Numbered block of the automation form: 1 When · 2 Who · 3 What · 4 Where. */
export function FormSection({ step, title, children }: FormSectionProps) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="flex items-center gap-2 text-sm font-medium text-fg">
        <span className="flex size-5 items-center justify-center rounded-full bg-hover text-2xs text-fg-secondary tabular">
          {step}
        </span>
        {title}
      </h3>
      <div className="flex flex-col gap-3 pl-7">{children}</div>
    </section>
  );
}
