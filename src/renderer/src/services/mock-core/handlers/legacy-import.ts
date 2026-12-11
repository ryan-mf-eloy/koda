import { record, result } from '../kernel';
import { MOCK_SETTING_DEFAULTS } from '../settings-defaults';
import type { MockContext } from './types';

type SkipReason = 'default' | 'invalid' | 'review' | 'unknown';

/** Legacy fields the import never applies but hands to the review card (L30 §5.10.1). */
const REVIEW = new Set(['permissionMode', 'worktreePath', 'workspaceFolder', 'git.worktreePath']);
/** Legacy fields with no setting at all (telemetry is never applied). */
const NEVER = new Set(['telemetry', 'storeLocally']);

/** The registry key a legacy field maps to: same name, or under `git.`/`notifications.`. */
function registryKey(field: string): string | undefined {
  for (const key of [field, `git.${field}`, `notifications.${field}`]) {
    if (MOCK_SETTING_DEFAULTS[key]) return key;
  }
  return undefined;
}

/** Same JS type as the default (`null` defaults take strings and numbers too). */
export function sameType(value: unknown, fallback: unknown): boolean {
  if (fallback === null)
    return value === null || typeof value === 'string' || typeof value === 'number';
  if (Array.isArray(fallback)) return Array.isArray(value);
  if (typeof fallback === 'object')
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  return typeof value === typeof fallback;
}

/**
 * The mock's `settings.importLegacy` (L26 §3, L30 §5.10.1), simplified: a field applies when it
 * names a registry key, has the default's type and differs from the default. Idempotent: the
 * second call applies nothing and answers `alreadyImported`.
 */
export function importLegacy(ctx: MockContext, input: Record<string, unknown>) {
  const { state, kernel } = ctx;
  if (state.legacyImportedAt !== null) {
    return result({ applied: [], skipped: [], alreadyImported: true }, kernel.head);
  }
  const applied: { key: string; value: unknown }[] = [];
  const skipped: { key: string; reason: SkipReason }[] = [];
  const fields = { ...record(input.preferences), ...record(input.settings) };
  for (const [field, value] of Object.entries(fields)) {
    if (NEVER.has(field)) {
      skipped.push({ key: field, reason: 'unknown' });
      continue;
    }
    const key = registryKey(field);
    if (!key) {
      skipped.push({ key: field, reason: 'unknown' });
      continue;
    }
    const fallback = MOCK_SETTING_DEFAULTS[key]?.default;
    if (!sameType(value, fallback)) skipped.push({ key, reason: 'invalid' });
    else if (REVIEW.has(field) || REVIEW.has(key)) {
      state.legacyReview.set(key, value);
      skipped.push({ key, reason: 'review' });
    } else if (JSON.stringify(value) === JSON.stringify(fallback))
      skipped.push({ key, reason: 'default' });
    else {
      state.settings.set(key, structuredClone(value));
      kernel.change('settings', key);
      applied.push({ key, value });
    }
  }
  state.legacyImportedAt = kernel.iso();
  return result(
    { applied, skipped, alreadyImported: false },
    kernel.change('settings', null, 'invalidate'),
  );
}
