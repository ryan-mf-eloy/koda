import type { ToolClass, ToolDefinitionView } from '@koda/contracts/entities/tool';
import type { DynamicToolDefinition, ToolCoveredWrites } from '../ports';
import { effectiveClasses, sortClasses } from './effective';
import { coveredValues, isDeferrableRow, type DefinitionRow } from './rows';

export function matches(
  row: DefinitionRow,
  def?: DynamicToolDefinition,
): def is DynamicToolDefinition {
  return (
    !!def && row.origin === def.origin && row.origin_ref === def.originRef && row.name === def.name
  );
}

export function visibleTo(view: ToolDefinitionView, visible: readonly ToolClass[]) {
  return (
    view.enabled &&
    (view.effectiveClasses.length === 0 || view.effectiveClasses.some((c) => visible.includes(c)))
  );
}

export function toolDescription(description: string, preview = false) {
  const limit = preview ? 200 : 1024;
  const lines = description.split('\n');
  const first = lines[0] ?? '';
  const last = lines.at(-1) ?? '';
  if (!first.startsWith('<untrusted_content '))
    return (preview ? first : description).slice(0, limit);
  if (!last.startsWith('</untrusted_content ')) return '';
  // Reserve the closing delimiter before clipping an approved description.
  const budget = limit - first.length - last.length - 2;
  if (budget <= 0) return '';
  const body = preview ? (lines[1] ?? '') : lines.slice(1, -1).join('\n');
  return [first, body.slice(0, budget), last].join(preview ? ' ' : '\n');
}

export function dynamicView(
  row: DefinitionRow,
  def: DynamicToolDefinition,
  covered: ToolCoveredWrites,
  alwaysLoaded: ReadonlySet<string>,
): ToolDefinitionView {
  const classes = sortClasses([...def.declared, ...def.defaults]);
  // Unverified overrides are narrowed against live classes during MAC recovery.
  const { enabled, override } = coveredValues(
    { ...row, classes: JSON.stringify(classes) },
    covered,
  );
  return {
    name: def.name,
    origin: def.origin,
    originRef: def.originRef,
    group: def.origin,
    titleKey: 'tool.label.used',
    description: toolDescription(def.description),
    classes,
    effectiveClasses: override === null ? [...classes] : effectiveClasses({ ...def, override }),
    dynamicClasses: false,
    taints: true,
    deferred: isDeferrableRow({ ...row, group_key: def.origin }, alwaysLoaded),
    enabled,
    tokenEstimate: def.tokenEstimate,
  };
}
