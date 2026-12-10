import { useTranslation } from 'react-i18next';
import type { Agent, Task } from '@/domain';
import { collectLabels, UNASSIGNED, type FilterKey } from '../lib/filters';
import { priorities, sources } from '../lib/meta';
import { LabelDot } from './LabelDot';
import { AssigneeAvatar } from './AssigneeAvatar';
import { asOption } from './assignee-option';
import { PriorityIcon } from './PriorityIcon';
import { SourceGlyph } from './SourceGlyph';
import type { FilterOption } from './FilterMenu';

/** Options for each filter menu, built from the agents and the labels in use. */
export function useFilterOptions(
  tasks: Task[],
  agents: Agent[],
): Record<FilterKey, FilterOption[]> {
  const { t } = useTranslation('tasks');
  return {
    assignees: [
      ...agents.map((agent) => ({
        value: agent.id,
        label: agent.name,
        icon: <AssigneeAvatar {...asOption} agent={agent} size="sm" />,
      })),
      {
        value: UNASSIGNED,
        label: t('unassigned'),
        icon: <AssigneeAvatar {...asOption} agent={undefined} size="sm" />,
      },
    ],
    priorities: priorities.map((priority) => ({
      value: priority,
      label: t(`priority.${priority}`),
      icon: <PriorityIcon priority={priority} />,
    })),
    labels: collectLabels(tasks).map((label) => ({
      value: label,
      label,
      icon: <LabelDot label={label} />,
    })),
    sources: sources.map((source) => ({
      value: source,
      label: t(`source.${source}`),
      icon: <SourceGlyph source={source} />,
    })),
  };
}
