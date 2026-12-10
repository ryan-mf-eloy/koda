import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { EditorSection } from '../lib/sections';

export interface SectionFrameProps {
  section: EditorSection;
  actions?: ReactNode;
  children: ReactNode;
}

/** Title + one-line description + optional actions, then the section body. */
export function SectionFrame({ section, actions, children }: SectionFrameProps) {
  const { t } = useTranslation('agents');
  return (
    <section className="flex flex-col gap-6">
      <header className="flex items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 id={`section-${section}`} className="text-lg font-medium">
            {t(`sections.${section}`)}
          </h2>
          <p className="text-sm text-fg-muted">{t(`sectionHints.${section}`)}</p>
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}
