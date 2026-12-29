import { useTranslation } from 'react-i18next';
import type { AgentView } from '@/services';
import { AgentAvatar } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';
import { roleLabel } from '@/shared/lib/role-label';

export interface AgentPickerProps {
  agents: AgentView[];
  value: string;
  onChange: (agentId: string) => void;
  /** Columns of the grid. */
  columns?: 3 | 4;
}

/** Agent cards with avatars; one is chosen (radio semantics, arrow keys move). */
export function AgentPicker({ agents, value, onChange, columns = 3 }: AgentPickerProps) {
  const { t } = useTranslation('automations');
  const move = (index: number, step: number) => {
    const next = agents[(index + step + agents.length) % agents.length];
    if (!next) return;
    onChange(next.coreId);
    document.getElementById(`agent-pick-${next.coreId}`)?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={t('form.who')}
      className={cn('grid gap-2', columns === 4 ? 'grid-cols-4' : 'grid-cols-3')}
    >
      {agents.map((agent, index) => {
        const selected = agent.coreId === value;
        return (
          <button
            key={agent.coreId}
            id={`agent-pick-${agent.coreId}`}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={
              selected || (index === 0 && !agents.some((row) => row.coreId === value)) ? 0 : -1
            }
            onClick={() => onChange(agent.coreId)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight' || event.key === 'ArrowDown') move(index, 1);
              else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') move(index, -1);
              else return;
              event.preventDefault();
            }}
            className={cn(
              'flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-left outline-none',
              'transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-ring',
              selected
                ? 'border-line-strong bg-selected'
                : 'border-line bg-surface hover:border-line-strong',
            )}
          >
            <AgentAvatar
              agent={agent}
              mood="idle"
              size="md"
              showStatus={false}
              animated={selected}
              label={null}
            />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium text-fg">{agent.name}</span>
              <span className="truncate text-xs text-fg-muted">{roleLabel(agent.role)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
