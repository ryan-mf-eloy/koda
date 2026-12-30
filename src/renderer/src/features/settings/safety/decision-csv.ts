import type { OutputOf } from '@/services';
import { csvLine } from '@/shared/lib/csv';

type Page = OutputOf<'guardrails.audit'>;
type Row = Page['items'][number];

/** The names stay the same in every language, as those of the usage file do (L21 §7). */
const COLUMNS: Record<string, (row: Row) => string> = {
  id: ({ id }) => String(id),
  time: ({ at }) => at,
  decision: ({ decision }) => decision,
  reasons: ({ reasonCodes }) => reasonCodes.join(' '),
  tool: ({ toolName }) => toolName,
  classes: ({ classes }) => classes.join(' '),
  mode: ({ effectiveMode }) => effectiveMode,
  taint: ({ taintState }) => taintState,
  unattended: ({ unattended }) => String(unattended),
  principal: ({ principal }) => principal,
  agent_id: ({ agentId }) => agentId,
  run_id: ({ runId }) => runId,
  step_id: ({ stepId }) => stepId ?? '',
  rule_id: ({ ruleId }) => ruleId ?? '',
  approval_id: ({ approvalId }) => approvalId ?? '',
};

/** 100,000 decisions of 500 each. More than that is no table for a person. */
const PAGES = 200;

/** The whole decision log, the newest first. It holds a digest of the arguments, never them. */
export async function decisionCsv(
  read: (cursor: string | undefined) => Promise<Page>,
): Promise<{ text: string; rows: number; truncated: boolean }> {
  const lines = [csvLine(Object.keys(COLUMNS))];
  let cursor: string | undefined;
  for (let page = 0; page < PAGES; page += 1) {
    const { items, nextCursor } = await read(cursor);
    for (const row of items)
      lines.push(csvLine(Object.values(COLUMNS).map((column) => column(row))));
    cursor = nextCursor ?? undefined;
    if (cursor === undefined) break;
  }
  return { text: lines.join(''), rows: lines.length - 1, truncated: cursor !== undefined };
}
