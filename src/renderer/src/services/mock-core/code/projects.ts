import type { RepoView, TrustPreview, WorktreeView } from '@koda/contracts/entities/code';
import type { InputOf } from '../../procedures';
import type { MockContext } from '../handlers/types';
import { hashOf } from '../connections/config';
import { fail, result } from '../kernel';
import { paginate } from '../handlers/lists';
import { assigned, forgeStatus, profile } from './profiles';
import { change, current, inUse, ok, reveal, safePath, trusted, type Handlers } from './shared';
import { cleanPanel, type Review } from './state';
import { forget } from './worktrees';

function cloneInfo(raw: string) {
  const url = URL.parse(raw);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    fail('git.url_refused');
  const parts = url.pathname.split('/').filter(Boolean);
  const owner = parts.at(-2),
    name = parts.at(-1)?.replace(/\.git$/, '');
  if (!owner || !name || owner.length > 256 || name.length > 256) fail('git.url_refused');
  const host: RepoView['host'] =
    url.hostname === 'github.com'
      ? 'github'
      : url.hostname === 'gitlab.com'
        ? 'gitlab'
        : url.hostname === 'bitbucket.org'
          ? 'bitbucket'
          : 'local';
  return { owner, name, host };
}
async function preview(ctx: MockContext, r: RepoView): Promise<TrustPreview> {
  const row = ctx.state.code.reviews.get(r.id) ?? fail('code.repo_not_found');
  const gitConfigHash = await hashOf([r.id, r.remoteName]);
  const reviewHash = await hashOf([row.realpath, gitConfigHash, row.setup, row.archive]);
  async function script(kind: 'setup' | 'archive') {
    return { commands: row[kind], hash: await hashOf(row[kind]), approved: row.approved.has(kind) };
  }
  return {
    realpath: row.realpath,
    gitConfigHash,
    reviewHash,
    entries: [{ kind: 'config', name: 'remote', display: r.remoteName }],
    ...(r.trust === 'trusted' ? { changedKeys: [] } : {}),
    ...(row.setup.length ? { setup: await script('setup') } : {}),
    ...(row.archive.length ? { archive: await script('archive') } : {}),
  };
}
type Confirmation =
  InputOf<'code.trustProject'> | InputOf<'code.confirmGitConfig'> | InputOf<'code.approveScripts'>;
async function confirm(ctx: MockContext, i: Confirmation) {
  const code = ctx.state.code;
  const r = code.repo(i.repoId);
  if (!('reviewHash' in i)) trusted(r);
  const hashes = await preview(ctx, r);
  const row = code.reviews.get(i.repoId) ?? fail('code.repo_not_found');
  if (ctx.state.vault.state !== 'unlocked') fail('vault.locked');
  if ('reviewHash' in i) {
    if (hashes.reviewHash !== i.reviewHash) fail('code.hash_stale');
    row.approved.clear();
    r.trust = 'trusted';
  } else if ('gitConfigHash' in i) {
    if (hashes.gitConfigHash !== i.gitConfigHash) fail('code.hash_stale');
  } else {
    if (
      (i.setupHash && i.setupHash !== hashes.setup?.hash) ||
      (i.archiveHash && i.archiveHash !== hashes.archive?.hash)
    )
      fail('code.hash_stale');
    if (i.setupHash) row.approved.add('setup');
    if (i.archiveHash) row.approved.add('archive');
  }
  ctx.kernel.change('vault', r.id);
  return result(current(ctx, r), change(ctx, r.id));
}
function review(realpath: string, files: { name: string; bytes: Uint8Array }[]): Review {
  const file = files.find((f) => f.name === '.koda/worktree.json');
  const row: Review = { realpath, setup: [], archive: [], approved: new Set() };
  if (!file) return row;
  try {
    const config: unknown = JSON.parse(new TextDecoder().decode(file.bytes));
    if (!config || typeof config !== 'object') fail('code.script_not_approved');
    for (const key of ['setup', 'archive'] as const) {
      const commands: unknown = Reflect.get(config, key) ?? [];
      if (
        !Array.isArray(commands) ||
        commands.length > 100 ||
        !commands.every((v) => typeof v === 'string' && v.length <= 4096)
      )
        fail('code.script_not_approved');
      row[key] = commands;
    }
    return row;
  } catch {
    fail('code.script_not_approved');
  }
}
function add(i: InputOf<'code.addProject'>, ctx: MockContext) {
  if (i.hostId && i.hostId !== 'hst_local') fail('code.path_denied');
  const pick = ctx.state.files.take('path' in i ? i.path : i.into, ctx.clientId);
  if (!('files' in pick) || !pick.name || pick.name.length > 256 || /[/\\\p{Cc}]/u.test(pick.name))
    fail('code.path_denied');
  safePath(pick.name);
  const code = ctx.state.code;
  const realpath = '/mock/' + pick.name;
  for (const [id, row] of code.reviews)
    if (row.realpath === realpath) return result(current(ctx, code.repo(id)), ctx.kernel.head);
  if (ctx.state.worktrees.size >= 200) fail('worktree.limit');
  const remote =
    'cloneUrl' in i
      ? cloneInfo(i.cloneUrl)
      : { name: pick.name, host: 'local' as const, owner: 'local' };
  const repoId = ctx.kernel.newId('rep');
  const tree: WorktreeView = {
    id: ctx.kernel.newId('wtr'),
    repoId,
    state: 'ready',
    primary: true,
    name: 'primary',
    displayPath: '…/' + pick.name,
    added: 0,
    removed: 0,
    branch: 'main',
    baseBranch: 'main',
    sessionIds: [],
    status: 'idle',
    setupState: 'none',
    keepAfterMerge: false,
  };
  const r: RepoView = {
    ...remote,
    id: repoId,
    hostId: 'hst_local',
    defaultBranch: 'main',
    remoteName: 'origin',
    objectFormat: 'sha1',
    trust: 'untrusted',
    worktrees: [tree],
  };
  const panel = cleanPanel();
  for (const { name: path, bytes } of pick.files) {
    if (path.startsWith('.git/') || path === '.koda/worktree.json') continue;
    if (!path || path.length > 4096 || path.includes('\0')) fail('code.path_denied');
    safePath(path);
    const binary = bytes.includes(0);
    const lines = binary
      ? []
      : new TextDecoder()
          .decode(bytes.slice(0, 65536))
          .replace(/\n$/, '')
          .split('\n')
          .map((content, n) => ({ kind: 'add' as const, content, newNumber: n + 1 }));
    const stat = { path, added: lines.length, removed: 0, revealOnly: reveal(path, bytes) };
    panel.changes.push({ ...stat, status: 'untracked', staged: false });
    panel.diffs.push({
      ...stat,
      status: 'added',
      language: 'text',
      binary,
      truncated: bytes.length > 65536,
      hunks: binary ? [] : [{ header: '@@ -0,0 +1,' + lines.length + ' @@', lines }],
    });
  }
  code.reviews.set(repoId, review(realpath, pick.files));
  code.panels.set(tree.id, panel);
  code.repos.set(repoId, r);
  ctx.state.worktrees.set(tree.id, tree.id);
  return result(r, change(ctx, r.id, tree.id));
}
function update(i: InputOf<'code.updateProject'>, ctx: MockContext) {
  const r = ctx.state.code.repo(i.repoId);
  for (const key of ['reviewerAgentId', 'ciAgentId'] as const) if (i[key]) ctx.state.agent(i[key]);
  if (i.remoteName && i.remoteName !== r.remoteName) fail('git.ref_not_found');
  if (i.gitProfileId) assigned(ctx, { ...r, gitProfileId: profile(ctx, i.gitProfileId).id });
  if (i.cleanup) {
    const tree = ctx.state.code.tree(i.cleanup.worktreeId);
    if (tree.repoId !== r.id) fail('code.worktree_not_found');
    tree.keepAfterMerge = i.cleanup.keep;
  }
  for (const key of ['reviewerAgentId', 'ciAgentId', 'gitProfileId'] as const) {
    const next = i[key];
    if (next === null) delete r[key];
    else if (next !== undefined) Object.assign(r, { [key]: next });
  }
  return result(current(ctx, r), change(ctx, r.id, i.cleanup?.worktreeId));
}
export const projectHandlers = {
  'code.listHosts': (_, ctx) => ctx.state.hosts.code(),
  'code.listRepos': (input, ctx) =>
    paginate(
      [...ctx.state.code.repos.values()].map((r) => current(ctx, r)),
      input,
      50,
      100,
    ),
  'code.getRepo': async (i, ctx) => {
    const r = ctx.state.code.repo(i.repoId);
    return {
      ...current(ctx, r),
      forgeStatus: forgeStatus(ctx, r),
      ...(i.preview ? { preview: await preview(ctx, r) } : {}),
    };
  },
  'code.addProject': add,
  'code.updateProject': update,
  'code.trustProject': (i, ctx) => confirm(ctx, i),
  'code.confirmGitConfig': (i, ctx) => confirm(ctx, i),
  'code.approveScripts': (i, ctx) => confirm(ctx, i),
  'code.removeProject': ({ repoId }, ctx) => {
    const code = ctx.state.code;
    const r = code.repo(repoId);
    if (r.worktrees.some((t) => inUse(ctx, t))) fail('code.worktrees_active');
    for (const tree of [...r.worktrees]) forget(ctx, tree);
    for (const [key, p] of code.pulls)
      if (p.repoId === repoId) {
        code.pulls.delete(key);
        code.timeline.delete(key);
        code.files.delete(key);
      }
    for (const [key, n] of code.notes)
      if (n.scope.startsWith('pr:' + repoId + '#')) code.notes.delete(key);
    for (const table of [code.issues, code.pipelines, code.explanations])
      for (const [key, item] of table) if (item.repoId === repoId) table.delete(key);
    for (const key of code.assignments.keys())
      if (key.startsWith(repoId + '#')) code.assignments.delete(key);
    for (const key of code.pullAccounts.keys())
      if (key.startsWith('pr:' + repoId + '#')) code.pullAccounts.delete(key);
    code.reviews.delete(repoId);
    code.repos.delete(repoId);
    return result(ok, change(ctx, repoId, undefined, true));
  },
} satisfies Handlers;
