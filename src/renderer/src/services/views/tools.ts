import type { ToolCall } from '@/domain';
import type { Translate } from './agents';

type ToolCallRow = Omit<ToolCall, 'label'> & { label: string; labelKey?: string };

/**
 * Tool rows and activity lines (L08 §9.2–§9.3, L30 §5.3): the Core sends message keys; the
 * renderer shows them translated. A row without a key keeps the label it came with.
 */
export function toolCallView(row: ToolCallRow, translate: Translate): ToolCall {
  if (!row.labelKey) return row;
  const label = translate({ key: row.labelKey, params: { tool: row.label } });
  return { ...row, label: label || row.label };
}

/** An activity reference (`tool.activity.*`, `agent.activity.*`) as one line, or null. */
export function activityLine(
  ref: { key: string; params?: Record<string, string | number> } | null | undefined,
  translate: Translate,
): string | null {
  if (!ref) return null;
  return translate(ref) || null;
}
