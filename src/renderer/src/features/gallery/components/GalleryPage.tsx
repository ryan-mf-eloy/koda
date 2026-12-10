import { usePageTab } from '@/shared/layout';
import type { GallerySection } from '../section';

const modules = import.meta.glob<{ section: GallerySection }>('../sections/*.tsx', { eager: true });

const sections = Object.values(modules)
  .map((module) => module.section)
  .sort((a, b) => a.order - b.order);

/** Living reference of the design system at /#/_ds. Not linked from the product UI. */
export function GalleryPage() {
  usePageTab({ title: 'Design system' });

  return (
    <div className="flex h-full" data-selectable>
      <nav className="w-52 shrink-0 overflow-y-auto border-r border-line p-3">
        <p className="px-2 pb-2 text-2xs font-medium text-fg-muted">Design system</p>
        {sections.map((section) => (
          <a
            key={section.id}
            href={`#/_ds?s=${section.id}`}
            onClick={(event) => {
              event.preventDefault();
              document.getElementById(section.id)?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="flex h-row items-center rounded-md px-2 text-sm text-fg-secondary hover:bg-hover hover:text-fg"
          >
            {section.title}
          </a>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-5xl flex-col gap-12 p-8">
          {sections.map(({ id, title, Component }) => (
            <section key={id} id={id} className="flex flex-col gap-4">
              <h2 className="text-xl font-semibold">{title}</h2>
              <Component />
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
