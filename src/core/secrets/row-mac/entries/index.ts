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

/**
 * Covered tables whose in-process writers do not sign yet: `agents` (L10 `insertAgent`,
 * `updateAgent`, `duplicate`; the agents context has no vault port and `compose/agents.ts` is
 * frozen) and `settings` (`settings.set` of `guardrails.*` keys through `db/settings.ts`). A
 * registered table whose owner writes `unsigned` rows would see every such write reset and every
 * mode capped at the next unlock, so production leaves them out until each owner signs through
 * `prepareCovered` / `rowMac` (listed for the coordinator). Tests register every entry.
 */
export const AWAITING_OWNER_SIGNING: ReadonlySet<string> = new Set(['agents', 'settings']);

/** The entries compose registers today: every M3 entry whose writers sign. */
export function liveCoveredEntries(platform: string): CoveredEntry[] {
  return m3CoveredEntries(platform).filter((e) => !AWAITING_OWNER_SIGNING.has(e.table));
}
