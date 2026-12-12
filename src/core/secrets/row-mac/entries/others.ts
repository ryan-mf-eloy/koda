import { TOOL_CLASSES } from '@koda/contracts/entities/tool';
import { SETTINGS_REGISTRY, isSettingKey } from '@koda/contracts/settings';
import { narrowerList, narrowerSetting } from './sets';
import type { CoveredEntry, CoveredValue, Row } from '../types';
import { byOrder, defaultEntry, fewerEntries, grantEntry } from './helpers';

/**
 * The covered tables of L03 (`trusted_folders`), L10 (`agents` permission columns under
 * `perm_mac`), L08 (`tool_definitions` overrides) and L26 (`settings` rows `guardrails.*`).
 * Registered at M3 by package M on the owners' behalf until each owner registers its own.
 */

const lowerFlag = byOrder([0, 1]);

export const trustedFoldersEntry: CoveredEntry = grantEntry({
  table: 'trusted_folders',
  owner: 'L03 §5.13',
  key: ['path'],
  columns: ['path', 'granted_at', 'granted_by', 'config_hash', 'revoked_at'],
  narrower: (_column, a) => a,
});

/** L10 §2 "Covered columns and their defaults". */
export const AGENT_DEFAULTS: Row = {
  perm_mode: 'ask',
  perm_send: 0,
  perm_spend: 0,
  perm_delete: 0,
  perm_publish: 0,
  perm_audience: 'only-me',
  external_memory: 'off',
  external_knowledge: 0,
  external_runtime_acks: '[]',
  fallback_allow_crossing: 0,
};

export const agentsEntry: CoveredEntry = defaultEntry({
  table: 'agents',
  owner: 'L10 §2',
  key: ['id'],
  columns: Object.keys(AGENT_DEFAULTS),
  macColumn: 'perm_mac',
  defaults: AGENT_DEFAULTS,
  narrower(column, a, b) {
    switch (column) {
      case 'perm_mode':
        return byOrder(['plan', 'ask', 'auto-edit', 'full-access'])(a, b);
      case 'perm_audience':
        return byOrder(['only-me', 'workspace', 'anyone'])(a, b);
      case 'external_memory':
        return byOrder(['off', 'pinned', 'pinned-and-recall'])(a, b);
      case 'external_runtime_acks':
        return fewerEntries(a, b);
      default:
        return lowerFlag(a, b);
    }
  },
});

function classList(value: CoveredValue): string[] | null {
  if (typeof value !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(value);
    // Only catalogue classes count (L00 §4.9): an unknown name neither narrows nor is kept.
    return Array.isArray(parsed) &&
      parsed.length <= TOOL_CLASSES.length &&
      parsed.every((c) => typeof c === 'string' && (TOOL_CLASSES as readonly string[]).includes(c))
      ? (parsed as string[])
      : null;
  } catch {
    return null;
  }
}

const toolsBase = defaultEntry({
  table: 'tool_definitions',
  owner: 'L08 §2.1',
  key: ['name'],
  columns: ['classes_override', 'enabled'],
  context: ['classes'],
  defaults: { classes_override: null, enabled: 1 },
  narrower(column, a, b) {
    if (column === 'enabled') return lowerFlag(a, b);
    // More effective classes allow less: compared as sets, the union narrows (adv-m3 tools #1,
    // #23). `null` (no override) is the widest; a malformed list never wins.
    const valid = (list: unknown[]) => classList(JSON.stringify(list)) !== null;
    if (a === null) return classList(b) !== null ? b : a;
    if (b === null) return a;
    return narrowerList('more', a, b, valid);
  },
});

export const toolDefinitionsEntry: CoveredEntry = {
  ...toolsBase,
  // `classes_override` is kept only when it only adds classes (L08 §5.3 step 3, core5#2).
  sanitize(found) {
    const declared = classList(found.classes ?? null) ?? [];
    const override = classList(found.classes_override ?? null);
    const keepsOverride = override !== null && declared.every((c) => override.includes(c));
    const enabled = lowerFlag(found.enabled ?? 1, 1);
    const row: Row = {
      ...found,
      classes_override: keepsOverride ? (found.classes_override ?? null) : null,
      enabled,
    };
    const same =
      row.classes_override === (found.classes_override ?? null) && enabled === found.enabled;
    return { action: same ? 'kept_narrower' : 'reset_to_default', row };
  },
};

export { narrowerSetting };

/** The registry default of a `guardrails.*` key as stored JSON text (`null` when derived). */
export function settingDefault(key: string): CoveredValue {
  if (!isSettingKey(key)) return null;
  const spec = SETTINGS_REGISTRY[key].default as { value?: unknown };
  return 'value' in spec ? JSON.stringify(spec.value) : null;
}

export const guardrailSettingsEntry: CoveredEntry = defaultEntry({
  table: 'settings',
  owner: 'L26 §2.1, L09 §2.5',
  key: ['key'],
  columns: ['value'],
  where: "key glob 'guardrails.*'",
  narrower: (_column, a) => a,
  narrowerAt: (key, _column, a, b) => narrowerSetting(key, a, b),
  defaultFor: (row) => ({ key: row.key ?? null, value: settingDefault(String(row.key ?? '')) }),
});

/**
 * R102 (L04 §2.2): the two provider consents of the same kind as `agents.fallback_allow_crossing`.
 * A missing or failing row reads as consent withheld (0).
 */
export const modelDefaultsEntry: CoveredEntry = defaultEntry({
  table: 'model_defaults',
  owner: 'L04 §2.5, R102',
  key: ['id'],
  columns: ['fallback_allow_crossing'],
  defaults: { fallback_allow_crossing: 0 },
  narrower: (_column, a, b) => lowerFlag(a, b),
});

export const providerCredentialsEntry: CoveredEntry = defaultEntry({
  table: 'provider_credentials',
  owner: 'L04 §2.2, R102',
  key: ['id'],
  columns: ['rotate_on_limit'],
  defaults: { rotate_on_limit: 0 },
  narrower: (_column, a, b) => lowerFlag(a, b),
});
