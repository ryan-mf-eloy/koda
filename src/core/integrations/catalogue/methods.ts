import type {
  IntegrationEntry,
  IntegrationAuthMethod,
} from '@koda/contracts/integration-catalogue';
import type { ConnectMode, ConnectMethod } from '@koda/contracts/entities/integrations';
import type { ConnectionCaller } from '@koda/contracts/rpc/connection-service';
import { KODA_CIMD_URL } from '@koda/contracts/oauth';
import type { IntegrationCatalogueDeps } from './ports';

function field(name: string, secret = true) {
  return { name, secret, required: true, label: { key: 'integrations.field', params: { name } } };
}
function fields(id: string, auth: IntegrationAuthMethod) {
  switch (auth.type) {
    case 'client-credentials':
      return [
        ...auth.fields.map((name) => field(name)),
        ...(id === 'shopify' ? [field('account', false)] : []),
      ];
    case 'byo-oauth':
      return [field('clientId', false), ...(auth.confidential ? [field('clientSecret')] : [])];
    case 'device':
      return auth.clientId ? [] : [field('clientId', false)];
    case 'authorize-token':
      return [...(auth.keyOwner === 'byo' ? [field('apiKey')] : []), field('token')];
    case 'connection-string':
      return [field('connectionString')];
    case 'secret-url':
      return [field('url')];
    case 'token':
      return tokenFields(id, auth);
    default:
      return [];
  }
}

function tokenFields(id: string, auth: Extract<IntegrationAuthMethod, { type: 'token' }>) {
  const result = [field('token')];
  if (id === 'whatsapp') result.push(field('phoneNumberId', false), field('appSecret'));
  if (id === 'shopify') result.push(field('account', false));
  if (id === 'bitbucket') result.push(field('email'));
  for (const name of Object.values('extraHeaders' in auth ? (auth.extraHeaders ?? {}) : {}))
    result.push(field(name));
  return result;
}

export function pathDelivery(row: IntegrationEntry, method: IntegrationAuthMethod) {
  if (row.kind === 'remote-mcp' && row.native && method.type !== 'oauth-mcp') return 'm6';
  return row.delivery;
}

async function unavailable(
  row: IntegrationEntry,
  auth: IntegrationAuthMethod,
  deps: IntegrationCatalogueDeps,
  mode: ConnectMode,
  caller: ConnectionCaller,
) {
  if (pathDelivery(row, auth) > (deps.delivery ?? 'm5')) return 'integrations.delivery_pending';
  if (mode.kind === 'add' && !row.multiAccount) return 'integrations.method_unavailable';
  if (auth.type === 'cli') return cliReason(auth.binary, deps, mode, caller);
  if (missingClient(row.id, auth)) return 'integrations.registration_missing';
  return;
}

function missingClient(id: string, auth: IntegrationAuthMethod) {
  if ('clientId' in auth && auth.clientId) return false;
  switch (auth.type) {
    case 'oauth-mcp':
      return id === 'supabase' || (id === 'pagerduty' && !KODA_CIMD_URL);
    case 'device':
    case 'oauth-pkce':
      return true;
    case 'authorize-token':
      return auth.keyOwner === 'koda';
    default:
      return false;
  }
}

async function cliReason(
  binary: 'gh' | 'glab',
  deps: IntegrationCatalogueDeps,
  mode: ConnectMode,
  caller: ConnectionCaller,
) {
  if (caller.principal === 'local-desktop' && !caller.signal?.aborted) {
    try {
      if (await deps.cliAvailable?.(binary, mode, caller)) return;
    } catch {
      /* Failed login probes must leave the PAT path available. */
    }
  }
  return 'integrations.cli_missing';
}

export function methodsFor(
  row: IntegrationEntry,
  deps: IntegrationCatalogueDeps,
  mode: ConnectMode,
  caller: ConnectionCaller,
): Promise<ConnectMethod[]> {
  return Promise.all(
    row.auth.map(async (auth, index) => {
      const reason = await unavailable(row, auth, deps, mode, caller);
      const method: ConnectMethod = {
        type: auth.type,
        available: !reason,
        guideUrl: auth.guideUrl,
        fields: fields(row.id, auth),
      };
      if (reason) method.reason = { key: reason };
      else if (row.verifiedMethod === index) method.preferred = true;
      else if (row.verifiedMethod !== undefined || row.verification !== 'verified')
        method.reason = { key: 'integrations.unverified_notice' };
      if ('manifest' in auth && auth.manifest) method.manifest = auth.manifest;
      if ('scopes' in auth && auth.scopes) method.scopes = [...auth.scopes];
      return method;
    }),
  );
}
