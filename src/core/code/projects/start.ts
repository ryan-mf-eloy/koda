import { KodaError, isKodaError } from '../../kernel';
import type { ProjectsDeps } from './ports';
import type { ProjectService, WorkingCopy } from '../ports';
import type { Catalog, Repo } from './catalog';
import { commands } from './shared';
import { identity } from './profiles';
import { remoteInfo, slug } from './discovery';
import { checkpointRef } from './checkpoints';
type Create = Parameters<ProjectService['createWorktree']>[0];
export function transfer(
  d: ProjectsDeps,
  r: Repo,
  direction: 'fetch' | 'push',
  remote = r.remote_name,
) {
  const picker = identity(d, r.git_profile_id, r.forge);
  const accountId = picker ? picker.accountId : d.forge.status(r.id).account?.id;
  return { repoId: r.id, remote, direction, ...(accountId ? { accountId } : {}) };
}
export async function fetchRemote(
  d: ProjectsDeps,
  c: Catalog,
  w: WorkingCopy,
  signal: AbortSignal,
  ref?: string,
  url?: string,
) {
  const r = c.row(w.repoId);
  if (ref) d.git.validate(ref, 'ref');
  const remote = url ?? r.remote_name;
  d.git.validate(remote, url ? 'url' : 'remote');
  const trustedHash = r.trust === 'trusted' ? await c.authority(w, signal) : undefined;
  const options = trustedHash
    ? { trustedHash, transfer: transfer(d, r, 'fetch', remote) }
    : { transfer: { repoId: r.id, remote, direction: 'fetch' as const } };
  await commands(
    d,
    w.root,
    signal,
  )(['fetch', '--no-recurse-submodules', '--end-of-options', remote, ...(ref ? [ref] : [])], {
    ...options,
    timeoutMs: ref ? 60000 : 120000,
  });
  return d.db.write((tx) => {
    tx.conn.prepare('update repos set last_fetch_at=? where id=?').run(d.clock.now(), r.id);
    return c.feed(tx, r.id, w.worktreeId);
  });
}
export async function resolveRef(
  d: ProjectsDeps,
  w: WorkingCopy,
  ref: string,
  signal?: AbortSignal,
) {
  d.git.validate(ref, 'ref');
  const result = await commands(
    d,
    w.root,
    signal,
  )(['rev-parse', '--verify', '--quiet', '--end-of-options', ref + '^{commit}'], {
    acceptExit: [0, 1, 128],
  });
  if (result.exitCode) throw new KodaError('git.ref_not_found');
  return d.git.oid(result.text, w.format);
}
export async function base(
  d: ProjectsDeps,
  c: Catalog,
  w: WorkingCopy,
  input: Create,
  signal: AbortSignal,
) {
  const { from } = input;
  const r = c.row(input.repoId);
  const run = commands(d, w.root, signal);
  const prefix = String(d.settings.get('git.branchPrefix') ?? 'koda/');
  if ('ref' in from) d.git.validate(from.ref, 'ref');
  if ('checkpoint' in from && !checkpointRef.test(from.checkpoint))
    throw new KodaError('git.invalid_ref');
  let offline = false;
  let branch: string, name: string, sha: string, source: 'fork' | 'same-repo' | undefined;
  if ('pull' in from) {
    const head = await d.forge.pullSource(r.id, from.pull, signal);
    d.git.validate(head.branch, 'branch');
    source = head.source;
    const expected =
      r.forge === 'bitbucket' && /^[a-f0-9]{12,39}$/.test(head.headSha)
        ? head.headSha
        : d.git.oid(head.headSha, w.format);
    if (head.cloneUrl) {
      d.git.validate(head.cloneUrl, 'url');
      if (
        !r.forge_base_url ||
        !head.cloneUrl.startsWith('https://') ||
        remoteInfo(d, head.cloneUrl)?.base !== r.forge_base_url
      )
        throw new KodaError('git.url_refused');
    }
    const ref = head.cloneUrl
      ? 'refs/heads/' + head.branch
      : source === 'same-repo'
        ? head.branch
        : r.forge === 'gitlab'
          ? 'refs/merge-requests/' + from.pull + '/head'
          : 'refs/pull/' + from.pull + '/head';
    await fetchRemote(d, c, w, signal, ref, head.cloneUrl);
    sha = await resolveRef(d, w, 'FETCH_HEAD', signal);
    if (!sha.startsWith(expected)) throw new KodaError('forge.pr_head_mismatch');
    name = 'pr-' + from.pull;
    const existing = await run(['show-ref', '--verify', '--quiet', 'refs/heads/' + head.branch], {
      acceptExit: [0, 1],
    });
    branch = source === 'same-repo' && existing.exitCode ? head.branch : prefix + name;
  } else {
    if ('issue' in from) {
      const title = slug(await d.forge.issueTitle(r.id, from.issue, signal));
      name = from.issue + (title ? '-' + title : '');
    } else if ('checkpoint' in from) name = 'fork-' + d.ids.ulid().toLowerCase();
    else name = input.name || slug(from.ref) || d.ids.ulid().toLowerCase();
    branch = prefix + name;
    let ref = 'checkpoint' in from ? from.checkpoint : 'ref' in from ? from.ref : r.default_branch;
    if (
      !('checkpoint' in from) &&
      !(
        await run(['remote', 'get-url', '--end-of-options', r.remote_name], {
          acceptExit: [0, 2, 128],
        })
      ).exitCode
    ) {
      try {
        await fetchRemote(d, c, w, signal, ref);
        ref = 'FETCH_HEAD';
      } catch (e) {
        if (!isKodaError(e) || !['git.network', 'git.ref_not_found'].includes(e.code)) throw e;
        offline = e.code === 'git.network';
      }
    }
    sha = await resolveRef(d, w, ref, signal);
  }
  d.git.validate(branch, 'branch');
  return { branch, name: input.name ?? name, sha, source, offline };
}
