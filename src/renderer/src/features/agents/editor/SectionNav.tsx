import {
  Activity,
  Fingerprint,
  FileText,
  Gauge,
  HardDrive,
  ShieldCheck,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStore } from 'zustand';
import { conceptIcons } from '@/design-system/icons';
import { cn } from '@/shared/lib/cn';
import { editorSections, type EditorSection } from '../lib/sections';
import { useDraftStore } from '../store/draft-context';
import { dirtySections } from '../store/draft-store';

const icons: Record<EditorSection, LucideIcon> = {
  overview: Activity,
  identity: Fingerprint,
  instructions: FileText,
  model: conceptIcons.model,
  memory: conceptIcons.memory,
  knowledge: conceptIcons.knowledge,
  tools: conceptIcons.tool,
  skills: conceptIcons.skill,
  routines: conceptIcons.routine,
  artifacts: conceptIcons.artifact,
  storage: HardDrive,
  permissions: ShieldCheck,
  limits: Gauge,
  danger: TriangleAlert,
};

export interface SectionNavProps {
  value: EditorSection;
  onChange: (section: EditorSection) => void;
}

/**
 * Sticky vertical nav; a dot marks sections with unsaved changes.
 * When the editor is narrow it folds to an icon rail (labels stay for screen readers and tooltips).
 */
export function SectionNav({ value, onChange }: SectionNavProps) {
  const { t } = useTranslation('agents');
  const store = useDraftStore();
  const dirtyKey = useStore(store, (state) => [...dirtySections(state)].join(','));
  const dirty = new Set(dirtyKey.split(','));

  return (
    <nav
      aria-label={t('editor.sectionsLabel')}
      className="sticky top-0 hidden w-8 shrink-0 self-start md:block @3xl:w-[200px]"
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
                title={t(`sections.${section}`)}
                onClick={() => onChange(section)}
                className={cn(
                  'relative flex h-row w-full items-center gap-2.5 rounded-md px-2 text-sm outline-none',
                  'transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-ring',
                  selected
                    ? 'bg-selected text-fg'
                    : 'text-fg-secondary hover:bg-hover hover:text-fg',
                  section === 'danger' && !selected && 'text-danger hover:text-danger',
                )}
              >
                <Icon strokeWidth={1.75} className="size-4 shrink-0" />
                <span className="sr-only flex-1 truncate text-left @3xl:not-sr-only">
                  {t(`sections.${section}`)}
                </span>
                {dirty.has(section) ? (
                  <span
                    role="img"
                    className="absolute top-1 right-1 size-1.5 rounded-full bg-warning @3xl:static"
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
