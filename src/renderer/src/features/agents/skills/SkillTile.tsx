import { conceptIcons } from '@/design-system/icons';
import { cn } from '@/shared/lib/cn';

export interface SkillTileProps {
  /** sm 32 (agent editor rows) · md 44 (library rows, editor header). */
  size?: 'sm' | 'md';
  className?: string;
}

const SkillIcon = conceptIcons.skill;

/** The neutral tile a skill row starts with, in the same family as the integration tiles. */
export function SkillTile({ size = 'md', className }: SkillTileProps) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center bg-inset text-fg-secondary ring-1 ring-line',
        size === 'md' ? 'size-11 rounded-xl' : 'size-8 rounded-lg',
        className,
      )}
    >
      <SkillIcon strokeWidth={1.75} className={size === 'md' ? 'size-5' : 'size-4'} />
    </span>
  );
}
