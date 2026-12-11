import { runCommand } from './data/hooks';
import { coreEntityId } from './legacy/fixture-ids';

/**
 * The Secure Form path of L03 §5.4 for a key typed in the UI (L04 §5.2, L30 §5.9 row 18): a form
 * is opened, the value is submitted straight to the Core and only the form id comes back. The
 * value is a parameter of this call and nothing else: no store, reducer, cache entry or log holds
 * it, and `secrets.submitRequested` is `sensitive` (never queued or resent, L30 §5.4 rule 1).
 */

/** The form id (`sfm_…`) a provider command claims as `secretFormId`. */
export type SecretFormId = `sfm_${string}`;

const API_KEY_FIELD = {
  name: 'key',
  label: 'API key',
  labelKey: 'providers:connection.apiKey',
  kind: 'secret' as const,
  required: true,
  secretKind: 'api-key' as const,
};

/** Opens a one-field form for a provider key and submits `value` to it. */
export async function submitProviderKey(
  value: string,
  connectionId?: string,
): Promise<SecretFormId> {
  const form = await runCommand('secrets.createForm', {
    purposeKey: 'providers.add_key',
    fields: [API_KEY_FIELD],
    target: {
      kind: 'provider-credential',
      ...(connectionId ? { id: coreEntityId('prv', connectionId) } : {}),
    },
  });
  try {
    await runCommand('secrets.submitRequested', { requestId: form.requestId, value });
  } catch (error) {
    await runCommand('secrets.cancelRequested', { requestId: form.requestId }).catch(() => {});
    throw error;
  }
  return form.requestId as SecretFormId;
}
