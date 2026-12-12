import type { CoveredEntry } from '../types';
import {
  budgetsEntry,
  egressHostsEntry,
  guardrailRulesEntry,
  guardrailStateEntry,
  unsandboxedTargetsEntry,
} from './guardrails';
import { agentsEntry, guardrailSettingsEntry, toolDefinitionsEntry } from './others';

export { DEFAULT_EGRESS, SEEDED_BUDGETS } from './guardrails';
export { AGENT_DEFAULTS, narrowerSetting } from './others';

/**
 * Every covered table of the M3 schema except `trusted_folders` (L03's own, registered by
 * `createSecrets`) (L03 §5.14 table, L09 §5.19), registered in compose's
 * step 2 before anything reads a covered row. `runtime_full_access_acks` (L05, M6) and
 * `integration_grants` (L16, M5) do not exist yet; their owners register them when they land.
 */
export function m3CoveredEntries(platform: string): CoveredEntry[] {
  return [
    guardrailStateEntry,
    guardrailRulesEntry,
    egressHostsEntry,
    budgetsEntry,
    unsandboxedTargetsEntry(platform),
    agentsEntry,
    toolDefinitionsEntry,
    guardrailSettingsEntry,
  ];
}
