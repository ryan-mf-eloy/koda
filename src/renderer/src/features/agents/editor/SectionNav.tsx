import {
  Activity,
  BookOpen,
  Brain,
  Cpu,
  FileText,
  Fingerprint,
  Package,
  Plug,
  Repeat,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStore } from 'zustand';
import { cn } from '@/shared/lib/cn';
import { editorSections, type EditorSection } from '../lib/sections';
import { useDraftStore } from '../store/draft-context';
import { dirtySections } from '../store/draft-store';

const icons: Record<EditorSection, LucideIcon> = {
  overview: Activity,
  identity: Fingerprint,
  instructions: FileText,
  model: Cpu,
  memory: Brain,
  knowledge: BookOpen,
  tools: Plug,
  skills: Sparkles,
  routines: Repeat,
  artifacts: Package,
  permissions: ShieldCheck,
  danger: TriangleAlert,
};

export interface SectionNavProps {
  value: EditorSection;
  onChange: (section: EditorSection) => void;
}

/** Sticky vertical nav; a dot marks sections with unsaved changes. */
export function SectionNav({ value, onChange }: SectionNavProps) {
  const { t } = useTranslation('agents');
  const store = useDraftStore();
  const dirtyKey = useStore(store, (state) => [...dirtySections(state)].join(','));
  const dirty = new Set(dirtyKey.split(','));

  return (
    <nav
      aria-label={t('editor.sectionsLabel')}
      className="sticky top-0 hidden w-[200px] shrink-0 self-start md:block"
    >
      <ul className="flex flex-col gap-px">
        {editorSections.map((section) => {
          const Icon = icons[section];
          const selected = section === value;
          return (
            <li
              key={section}
              className={section === 'danger' ? 'mt-3 border-t border-line pt-3' : undefined}
            >
              <button
                type="button"
                aria-current={selected ? 'page' : undefined}
                onClick={() => onChange(section)}
                className={cn(
                  'flex h-row w-full items-center gap-2.5 rounded-md px-2 text-sm outline-none',
                  'transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-ring',
                  selected
                    ? 'bg-selected text-fg'
                    : 'text-fg-secondary hover:bg-hover hover:text-fg',
                  section === 'danger' && !selected && 'text-danger hover:text-danger',
                )}
              >
                <Icon strokeWidth={1.75} className="size-4 shrink-0" />
                <span className="flex-1 truncate text-left">{t(`sections.${section}`)}</span>
                {dirty.has(section) ? (
                  <span
                    className="size-1.5 rounded-full bg-warning"
                    aria-label={t('editor.unsaved')}
                  />
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
