import { idSchema } from '@koda/contracts/schemas/ids';
import { join } from 'node:path';
import { KodaError } from '../../kernel';
import { publishEvent } from '../../db';
import { WorktreeNameSchema } from '@koda/contracts/entities/code';
import type { ProjectService } from '../ports';
import type { ProjectsDeps } from './ports';
import type { Catalog } from './catalog';
import { commands } from './shared';
import { limits } from './registry';
import { script, share, transition } from './scripts';
import { base, resolveRef } from './start';
import { slug } from './discovery';

export function creation(
  d: ProjectsDeps,
  c: Catalog,
): Pick<ProjectService, 'createWorktree' | 'runWorktreeScript'> {
  return {
    createWorktree(input, { principal, signal = new AbortController().signal }) {
      const { repoId, from, agentId } = input;
      return c.projects.run(repoId, async () => {
        const r = c.row(repoId),
          main = c.primary(repoId);
        if (!c.trusted(r)) throw new KodaError('code.untrusted');
        const { name, branch, sha, source, offline } = await base(d, c, main, input, signal);
        if (!WorktreeNameSchema.safeParse(name).success) throw new KodaError('git.invalid_ref');
        const parentOf = () =>
          join(
            String(d.settings.get('git.worktreePath') ?? d.worktreePath),
            slug(r.name) || repoId,
          );
        const parent = parentOf();
        const path = join(parent, name);
        if (!d.allowed(path) || (await d.workspace.realpath(path)) !== path)
          throw new KodaError('code.path_denied');
        if (await d.workspace.lstat(path)) throw new KodaError('worktree.name_taken');
        const id = d.ids.next('wtr'),
          now = d.clock.now();
        const kind =
          'pull' in from
            ? 'pull'
            : 'issue' in from
              ? 'issue'
              : 'checkpoint' in from
                ? 'checkpoint'
                : 'ref';
        d.db.write((tx) => {
          limits(tx, repoId);
          if (c.trees(repoId).some((t) => t.name === name || t.path === path))
            throw new KodaError('worktree.name_taken');
          tx.conn
            .prepare(
              "insert into worktrees(id,repo_id,name,path,branch,base_branch,base_sha,origin_kind,origin_issue_number,origin_pull_number,origin_pull_head,origin_checkpoint_ref,task_id,state,created_at,updated_at) values(?,?,?,?,?,?,?,?,?,?,?,?,?,'creating',?,?)",
            )
            .run(
              id,
              repoId,
              name,
              path,
              branch,
              r.default_branch,
              sha,
              kind,
              'issue' in from ? from.issue : null,
              'pull' in from ? from.pull : null,
              source ?? null,
              'checkpoint' in from ? from.checkpoint : null,
              input.taskId ?? null,
              now,
              now,
            );
          c.feed(tx, repoId, id);
        });
        try {
          await d.createParent(parent, () => {
            signal.throwIfAborted();
            const pending = c.tree(id);
            if (
              pending.state !== 'creating' ||
              pending.path !== path ||
              pending.repo_id !== repoId ||
              parentOf() !== parent ||
              !c.trusted(c.row(repoId))
            )
              throw new KodaError('code.path_denied');
          });
          if ((await d.workspace.realpath(parent)) !== parent)
            throw new KodaError('code.path_denied');
          const trustedHash = await c.authority(main, signal);
          await commands(
            d,
            main.root,
            signal,
          )(['worktree', 'add', '-b', branch, '--end-of-options', path, sha], {
            trustedHash,
            timeoutMs: 60000,
          });
          transition(d, c, id, 'copying');
          const w = { ...main, root: path, worktreeId: id };
          const warnings: Array<'copy_limit' | 'offline'> = offline ? ['offline'] : [];
          if (await share(d, w, signal)) warnings.push('copy_limit');
          await script(d, c, w, 'setup', signal);
          if (c.tree(id).state === 'copying')
            transition(d, c, id, 'ready', r.setup_script_hash_ok ? 'skipped' : 'none');
          return d.db.write((tx) => {
            publishEvent(d, tx, 'worktree.created', principal, { repoId: r.id, worktreeId: id });
            publishEvent(d, tx, 'git.branch_created', principal, {
              repoId: r.id,
              worktreeId: id,
              createdByKoda: true,
              agentId: agentId ? idSchema('agt').parse(agentId) : undefined,
              branch,
              headSha: sha,
              dedupKey: repoId + ':branch:' + id,
            });
            return {
              value: { ...c.treeView(c.tree(id)), ...(warnings.length ? { warnings } : {}) },
              changeSeq: c.feed(tx, repoId, id),
            };
          });
        } catch (e) {
          transition(d, c, id, 'failed');
          throw e;
        }
      });
    },
    async runWorktreeScript({ worktreeId, kind }, { signal = new AbortController().signal }) {
      return c.writers.run(worktreeId, async () => {
        const w = c.resolve(worktreeId);
        d.db.writeDurable(() => {});
        const terminalId = await script(d, c, w, kind, signal, true);
        if (!terminalId) throw new KodaError('code.script_not_approved');
        return {
          value: { terminalId: idSchema('trm').parse(terminalId) },
          changeSeq: d.feed.head(),
        };
      });
    },
  };
}
export async function createBranch(
  d: ProjectsDeps,
  c: Catalog,
  repoId: string,
  branch: string,
  start: string,
) {
  d.git.validate(branch, 'branch');
  const main = c.primary(repoId);
  const sha = await resolveRef(d, main, start);
  const trustedHash = await c.authority(main);
  await commands(d, main.root)(['branch', '--', branch, sha], { trustedHash });
  d.db.write((tx) => {
    publishEvent(d, tx, 'git.branch_created', 'system', {
      repoId: c.row(repoId).id,
      branch,
      headSha: sha,
      createdByKoda: true,
      dedupKey: repoId + ':branch:' + branch + ':' + sha,
    });
    c.feed(tx, repoId);
  });
}
