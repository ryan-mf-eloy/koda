import { randomBytes } from 'node:crypto';
import { credentialChannel } from '../../provider-net';
import { KodaError } from '../../kernel';
import { httpsRepository, matchesGitCredential, type GitAuthorization } from '../../code';
import { bindGitAccount } from '../../integrations';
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

/** Lets the Git of one call ask for its credential, until it is put away. */
export type Channel = (
  signal: AbortSignal,
  answer: (request: string) => Promise<string>,
) => Promise<Pick<NonNullable<GitAuthorization['credential']>, 'helperPath' | 'dispose'>>;

type Runtime = Pick<KnowledgeRuntime, 'db' | 'clock' | 'accounts'>;

async function helper(
  d: Runtime,
  accountId: string,
  url: URL,
  direction: 'clone' | 'fetch' | 'push',
  signal: AbortSignal,
  checkSource?: (id: string) => void | Promise<void>,
  /** Where the helper of Git is. On this computer when nothing else is said. */
  open: Channel = (live, answer) =>
    credentialChannel(d.clock, live, randomBytes(20).toString('hex'), answer),
): Promise<NonNullable<GitAuthorization['credential']>> {
  signal.throwIfAborted();
  const endpoint = httpsRepository(url.href);
  const active = d.accounts.activeSignal(accountId, signal);
  const req = { accountId, protocol: 'https', host: endpoint.host };
  const bound = bindGitAccount(d, req, direction);
  async function check() {
    active.throwIfAborted();
    await checkSource?.(bound.id);
    active.throwIfAborted();
    bound.check();
  }
  await check();
  const relay = await open(active, async (request) => {
    if (!matchesGitCredential(request, endpoint)) return '';
    await check();
    const token = await d.accounts.getForgeCredential(req, active);
    if (!token || /[\s\0]/.test(token)) return '';
    await check();
    return 'username=' + bound.username + '\npassword=' + token + '\n\n';
  });
  return { accountId, ...relay };
}

export async function forgeHelper(
  d: KnowledgeRuntime,
  accountId: string,
  url: URL,
  signal: AbortSignal,
) {
  const row = d.db.conn
    .prepare<[string], { integration_id: string; base_url: string | null }>(
      'SELECT integration_id,base_url FROM integration_accounts WHERE id=?',
    )
    .get(accountId);
  if (!row || forgeOrigin(row.integration_id, row.base_url ?? undefined) !== url.origin)
    throw expired();
  return helper(d, accountId, url, 'fetch', signal, (id) => {
    authorizedRead(d, id, accountId, 'get_file');
  });
}

export function projectHelper(
  d: Runtime,
  accountId: string,
  url: URL,
  direction: 'clone' | 'fetch' | 'push',
  signal: AbortSignal,
  recheck: () => Promise<void>,
  open?: Channel,
) {
  return helper(d, accountId, url, direction, signal, recheck, open);
}
