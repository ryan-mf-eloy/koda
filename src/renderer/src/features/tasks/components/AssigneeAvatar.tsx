import { UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Agent } from '@/domain';
import { Tooltip } from '@/design-system/primitives';
import { AgentAvatar, type MascotSize } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';

export interface AssigneeAvatarProps {
  agent: Agent | undefined;
  size?: MascotSize;
  /** Show a tooltip with the agent's name. */
  tooltip?: boolean;
  ringClassName?: string;
  className?: string;
}

const emptySizes: Partial<Record<MascotSize, string>> = {
  xs: 'size-4',
  sm: 'size-5',
  md: 'size-7',
};

/** Agent mascot with live mood, or a dashed placeholder when nobody is assigned. */
export function AssigneeAvatar({
  agent,
  size = 'sm',
  tooltip = true,
  ringClassName,
  className,
}: AssigneeAvatarProps) {
  const { t } = useTranslation('tasks');
  const name = agent?.name ?? t('unassigned');
  const node = agent ? (
    <AgentAvatar agent={agent} size={size} ringClassName={ringClassName} className={className} />
  ) : (
    <span
      role="img"
      aria-label={name}
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full border border-dashed border-line-strong text-fg-faint',
        emptySizes[size] ?? 'size-5',
        className,
      )}
    >
      <UserRound strokeWidth={1.75} className="size-2.5" />
    </span>
  );
  if (!tooltip) return node;
  return (
    <Tooltip content={name}>
      <span className="inline-flex">{node}</span>
    </Tooltip>
  );
}
