import { useState } from 'react';
import type { Agent, Model, UsageReport } from '@/domain';
import { BreakdownDetail } from './BreakdownDetail';
import { BreakdownTable } from './BreakdownTable';

export interface BreakdownTabProps {
  kind: 'models' | 'agents';
  report: UsageReport;
  agents: Agent[];
  models: Model[];
}

/** Models or Agents: a detail chart that follows the selected row, then a sortable table. */
export function BreakdownTab({ kind, report, agents }: BreakdownTabProps) {
  const rows = kind === 'models' ? report.byModel : report.byAgent;
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0];

  return (
    <div className="flex flex-col gap-4">
      {selected ? (
        <BreakdownDetail
          kind={kind}
          report={report}
          row={selected}
          agent={agents.find((agent) => agent.id === selected.id)}
        />
      ) : null}
      <BreakdownTable
        kind={kind}
        report={report}
        rows={rows}
        agents={agents}
        selectedId={selected?.id}
        onSelect={setSelectedId}
      />
    </div>
  );
}
