import { randomBytes } from 'node:crypto';
import { credentialChannel } from '../../provider-net';
import { KodaError } from '../../kernel';
import type { GitAuthorization } from '../../code';
import { authorizedRead } from './m5-knowledge-access';
import type { KnowledgeRuntime } from './m5-knowledge';

const expired = () => new KodaError('integrations.account_expired');
export function forgeOrigin(id: string, site?: string) {
  if (id !== 'github' && id !== 'gitlab') throw expired();
  const origin = site ?? 'https://' + id + '.com';
  const parsed = URL.parse(origin);
  if (!parsed || parsed.protocol !== 'https:' || parsed.origin !== origin) throw expired();
  return origin;
}
function source(d: KnowledgeRuntime, accountId: string, url: URL) {
  const row = d.db.conn
    .prepare<[string], { integration_id: string; base_url: string | null }>(
      'SELECT integration_id,base_url FROM integration_accounts WHERE id=?',
    )
    .get(accountId);
  if (!row || forgeOrigin(row.integration_id, row.base_url ?? undefined) !== url.origin)
    throw expired();
  authorizedRead(d, row.integration_id, accountId, 'get_file');
  return row.integration_id;
}
function matches(request: string, url: URL) {
  const fields = new Map<string, string>();
  for (const line of request.split('\n')) {
    if (!line) break;
    const i = line.indexOf('=');
    if (i < 1) return false;
    const key = line.slice(0, i);
    if (!['protocol', 'host', 'path'].includes(key)) continue;
    if (fields.has(key)) return false;
    fields.set(key, line.slice(i + 1));
  }
  return (
    fields.get('protocol') === 'https' &&
    fields.get('host') === url.host &&
    fields.get('path') === decodeURIComponent(url.pathname.slice(1))
  );
}
export async function forgeHelper(
  d: KnowledgeRuntime,
  accountId: string,
  url: URL,
  signal: AbortSignal,
): Promise<NonNullable<GitAuthorization['credential']>> {
  signal.throwIfAborted();
  const id = source(d, accountId, url);
  const relay = await credentialChannel(
    d.clock,
    signal,
    randomBytes(20).toString('hex'),
    async (request) => {
      if (signal.aborted || !matches(request, url)) return '';
      source(d, accountId, url);
      const token = await d.accounts.getForgeCredential({
        accountId,
        protocol: 'https',
        host: url.host,
      });
      if (!token || /[\s\0]/.test(token) || signal.aborted) return '';
      source(d, accountId, url);
      return (
        'username=' +
        (id === 'github' ? 'x-access-token' : 'oauth2') +
        '\npassword=' +
        token +
        '\n\n'
      );
    },
  );
  return { accountId, ...relay };
}
