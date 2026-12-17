import { lfsUpload } from './lfs';
import * as z from 'zod';
import { KodaError } from '../../kernel';
import type { GitInvocation } from '../ports';
import { authorized } from '../policy';
import { command, destination, refused } from './arguments';
import type { Execute, ProjectGitDeps } from './process';
import { networkKey, type Setting } from './registry';
import { configuration, review } from './review';

type Transfer = NonNullable<GitInvocation['transfer']>;
const mismatch = () => new KodaError('git.credential_host_mismatch');

function restrictions(settings: Setting[]) {
  for (const { key, local, value } of settings) {
    if (
      /^(?:core\.gitproxy|remote\..+\.(?:uploadpack|receivepack|vcs|proxy|proxyauthmethod|serveroption)|fetch\.bundleuri|transfer\.bundleuri|extensions\.partialclone|remote\..+\.promisor)$/i.test(
        key,
      )
    )
      throw refused();
    if (local && /^url\./i.test(key)) throw refused();
    if (
      /^http\./i.test(key) &&
      !/^http\.(proxy|sslverify|extraheader|curloptresolve|followredirects)$/i.test(key)
    )
      throw refused();
    if (/^remote\..+\.(?:url|pushurl)$/i.test(key)) destination(value);
    if (/^remote\..+\.mirror$/i.test(key) && !/^(false|off|no|0)$/i.test(value)) throw refused();
  }
}
async function effective(exec: Execute, t: Transfer, overrides: string[]) {
  const fetch = await exec(['ls-remote', '--get-url', '--end-of-options', t.remote], { overrides });
  const raw = fetch.stdout.toString().replace(/\r?\n$/, '');
  const fetched = destination(raw);
  if (t.direction !== 'push' || t.remote.includes(':')) return { url: fetched, raw };
  const push = await exec(['remote', 'get-url', '--push', '--all', '--end-of-options', t.remote], {
    overrides,
  });
  const result = z
    .array(z.string().min(1))
    .min(1)
    .safeParse(
      push.stdout
        .toString()
        .replace(/\r?\n$/, '')
        .split(/\r?\n/),
    );
  if (!result.success) throw refused();
  const urls = result.data.map(destination);
  const url = urls[0]!;
  if (urls.some((u) => u.href !== url.href)) throw mismatch();
  if (t.accountId && url.protocol === 'https:' && fetched.origin !== url.origin) throw mismatch();
  return { url, raw: result.data[0]! };
}
export async function transfer(
  d: ProjectGitDeps,
  i: GitInvocation,
  t: Transfer,
  exec: Execute,
  settings: Setting[],
  args: string[],
  sandboxed: boolean,
) {
  restrictions(settings);
  const { url, raw } = await effective(exec, t, args);
  if (url.protocol === 'https:') {
    const help = await exec(['help', '--config'], { overrides: args });
    if (!/^http\.curloptresolve\r?$/im.test(help.stdout.toString()))
      throw new KodaError('git.version_too_old');
  }
  const accountId =
    !i.trustedHash && settings.some((s) => s.local && networkKey.test(s.key))
      ? undefined
      : t.accountId;

  async function recheck() {
    const current = await configuration(exec);
    if (
      JSON.stringify(current) !== JSON.stringify(settings) ||
      (i.trustedHash && (await review(i.cwd, current)).gitConfigHash !== i.trustedHash)
    )
      throw new KodaError('code.git_config_changed');
    if ((await effective(exec, t, args)).raw !== raw) throw mismatch();
  }
  const grant =
    url.protocol === 'https:'
      ? await d.authorize({
          url: url.href,
          recheck,
          direction: t.direction,
          signal: i.signal,
          ...(accountId ? { accountId } : {}),
          ...(t.repoId ? { repoId: t.repoId } : {}),
        })
      : undefined;
  try {
    if (grant && (grant.host !== url.hostname || grant.port !== Number(url.port || 443)))
      throw mismatch();
    const overrides = [...args, ...(grant ? await authorized(url, accountId, grant) : [])];
    const protocol = grant ? 'https' : 'ssh';
    await recheck();
    if (t.direction === 'push') {
      await lfsUpload(exec, settings, i.cwd, url, t.remote, i.argv.at(-1)!, overrides);
      await recheck();
    }
    return await exec(command(i.argv), { overrides, sandboxed, protocol, primary: true });
  } finally {
    await grant?.credential?.dispose();
  }
}
