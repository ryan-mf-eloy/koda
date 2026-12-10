import { useTranslation } from 'react-i18next';
import type { Skill } from '@/domain';
import { SkillTile } from './SkillTile';

export interface SkillRowProps {
  skill: Skill;
  meta: string;
  onOpen: () => void;
}

/**
 * A library row in the catalogue language: tile, title, one line of "when to use", a quiet meta
 * line and one action. No border; the hover layer is the only frame.
 */
export function SkillRow({ skill, meta, onOpen }: SkillRowProps) {
  const { t } = useTranslation('agents');
  return (
    <div className="group relative -mx-2 flex min-w-0 items-center gap-3.5 rounded-xl px-2 py-2.5 transition-colors duration-(--duration-fast) hover:bg-hover">
      <SkillTile />
      <div className="flex min-w-0 flex-1 flex-col">
        <button
          type="button"
          onClick={onOpen}
          className="truncate text-left text-base font-medium text-fg outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-ring"
        >
          {skill.title}
        </button>
        <span className="truncate text-sm text-fg-secondary">{skill.description}</span>
        <span className="truncate text-xs text-fg-muted">{meta}</span>
      </div>
      <span
        aria-hidden
        className="relative shrink-0 rounded-full bg-hover px-3 py-1 text-sm font-medium text-fg-secondary transition-colors duration-(--duration-fast) group-hover:bg-active group-hover:text-fg"
      >
        {t('skills.open')}
      </span>
    </div>
  );
}
