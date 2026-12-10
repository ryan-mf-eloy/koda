import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent, UsageBreakdownRow } from '@/domain';
import { AgentAvatar, mascotHueColor } from '@/design-system/mascots';
import { Card, CardBody, CardHeader, CardTitle } from '@/design-system/primitives';
import { useFormatters } from '../lib/use-formatters';
import { ShareBar } from '../components/ShareBar';

export interface CostByAgentCardProps {
  rows: UsageBreakdownRow[];
  agents: Agent[];
  animationKey: string;
}

/** Horizontal bars, one per agent, scaled to the most expensive one. */
export function CostByAgentCard({ rows, agents, animationKey }: CostByAgentCardProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const max = Math.max(...rows.map((r) => r.costUsd), 0.0001);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('overview.costByAgent')}</CardTitle>
      </CardHeader>
      <CardBody className="flex flex-col gap-1">
        {rows.map((row) => {
          const agent = agents.find((a) => a.id === row.id);
          return (
            <Link
              key={row.id}
              to={`/agents/${row.id}`}
              className="-mx-2 grid h-8 grid-cols-[7.5rem_minmax(0,1fr)_4.5rem] items-center gap-3 rounded-md px-2 transition-colors duration-(--duration-fast) hover:bg-hover"
            >
              <span className="flex min-w-0 items-center gap-2">
                {agent ? (
                  <AgentAvatar
                    agent={agent}
                    size="xs"
                    showStatus={false}
                    animated={false}
                    label={null}
                  />
                ) : null}
                <span className="truncate text-sm text-fg">{row.label}</span>
              </span>
              <ShareBar
                key={animationKey}
                value={row.costUsd / max}
                color={agent ? mascotHueColor(agent.mascot.hue, { l: 0.72, c: 0.13 }) : undefined}
              />
              <span className="text-right font-mono text-xs text-fg tabular">
                {f.cost(row.costUsd)}
              </span>
            </Link>
          );
        })}
      </CardBody>
    </Card>
  );
}
