import type {
  IntegrationAuthMethod,
  IntegrationEntry,
} from '@koda/contracts/integration-catalogue';
import { KodaError } from '../../kernel';
import type { NativeContext, NativeDeps } from './ports';

export function denied(): never {
  throw new KodaError('integrations.host_not_allowed');
}
export function invalid(): never {
  throw new KodaError('integrations.api_credential_invalid');
}
export function unavailable(): never {
  throw new KodaError('integrations.method_unavailable');
}

export function binding(deps: NativeDeps, ctx: NativeContext) {
  const row = deps.catalogue.get(ctx.integrationId);
  const method = row.auth[ctx.methodIndex];
  if (!method || method.type === 'oauth-mcp' || !row.native || !ctx.accountId) return unavailable();
  const origin = selectOrigin(row, ctx);
  return { row, method, origin };
}
function selectOrigin(row: IntegrationEntry, ctx: NativeContext) {
  const hosts = row.native?.apiHosts ?? [];
  if (ctx.configuredOrigin !== undefined) {
    const origin = ctx.configuredOrigin;
    if (!['github', 'gitlab'].includes(row.id) || !URL.canParse(origin)) return denied();
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.origin !== origin) return denied();
    return origin;
  }
  if (row.regions) {
    const base = row.regions.find((r) => r.id === ctx.region)?.apiBase;
    if (!base || !hosts.includes(new URL(base).host)) return denied();
    return new URL(base).origin;
  }
  const first = hosts[0];
  if (!first || first.includes('{')) return denied();
  return 'https://' + first;
}

function tokenHeaders(method: IntegrationAuthMethod, ctx: NativeContext, token: string) {
  if (method.type === 'token' && 'transport' in method) {
    if (!/^\d+:[a-zA-Z0-9_-]+$/.test(token)) return invalid();
    return {} as Record<string, string>;
  }
  if (method.type === 'token' && 'header' in method) {
    if (ctx.integrationId === 'bitbucket') {
      const email = ctx.fields?.email;
      if (!email || /[:\s]/.test(email)) return invalid();
      token = Buffer.from(email + ':' + token).toString('base64');
    }
    return { [method.header]: method.prefix + token };
  }
  if (method.type === 'authorize-token') {
    const key = method.clientId ?? ctx.fields?.apiKey;
    if (!key || !/^[-\w]+$/.test(key) || !/^[-\w]+$/.test(token)) return invalid();
    return { Authorization: 'OAuth oauth_consumer_key="' + key + '", oauth_token="' + token + '"' };
  }
  return { Authorization: 'Bearer ' + token };
}
export async function authorize(deps: NativeDeps, ctx: NativeContext, signal: AbortSignal) {
  const { row, method, origin } = binding(deps, ctx);
  const host = row.id === 'github' && !ctx.configuredOrigin ? 'github.com' : new URL(origin).host;
  const token =
    method.type === 'cli' ? await deps.cliToken?.(method.binary, host, signal) : ctx.token;
  if (!token || /\s/.test(token)) return invalid();
  const headers = tokenHeaders(method, ctx, token);
  const sensitive = [
    token,
    ...Object.values(headers),
    ...Object.entries(ctx.fields ?? {})
      .filter(([key]) => !['email', 'clientId'].includes(key))
      .map(([, value]) => value),
  ];
  function clean<T>(output: T): T {
    function reflects(value: unknown): boolean {
      if (typeof value === 'string' || value instanceof Uint8Array) {
        const bytes = Buffer.from(value);
        return sensitive.some((s) => s && bytes.includes(s));
      }
      if (!value || typeof value !== 'object') return false;
      return Object.values(value).some(reflects);
    }
    if (reflects(output)) return invalid();
    return output;
  }
  return { origin, row, headers, clean };
}
