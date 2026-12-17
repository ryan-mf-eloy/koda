import * as z from 'zod';
import {
  Projects,
  Branches,
  Issues,
  IssueNotes,
  MergeRequestApprovals,
  MergeRequests,
  Pipelines,
  RepositoryFiles,
} from '@gitbeaker/rest';
import { gitlab } from './forge';
import { KodaError } from '../../kernel';
import type { Client } from './request';
import { identifier, label, parse, identity } from './identity';
import { content, created, message, operation, path, positive } from './operation';
const objectId = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
async function verifyFormat(c: Client, project: number, sha: string) {
  const remote = parse(
    z.object({
      id: z.literal(project),
      repository_object_format: z.enum(['sha1', 'sha256']),
      path_with_namespace: path.optional(),
    }),
    await new Projects(gitlab(c)).show(project),
  );
  if (sha.length !== (remote.repository_object_format === 'sha256' ? 64 : 40))
    throw new KodaError('forge.object_format_mismatch');
  return remote.path_with_namespace;
}
const project = { project: positive };
const item = { ...project, iid: positive };
const issue = z.object({ iid: positive, title: z.string().max(1024), state: label });
const pipeline = z.object({ id: identifier, status: label });
export const pushBranch = operation(
  z.strictObject({ ...project, repoId: label, branch: label, sha: objectId }),
  z.object({ sha: objectId }),
  async (c, a) => {
    if (!c.pushBranch) throw new KodaError('tool.not_found');
    const projectPath = await verifyFormat(c, a.project, a.sha);
    c.signal.throwIfAborted();
    await c.pushBranch({
      ...a,
      projectPath,
      async verifyBranch() {
        const branch = parse(
          z.object({ name: z.literal(a.branch), protected: z.boolean(), can_push: z.boolean() }),
          await new Branches(gitlab(c)).show(a.project, a.branch),
        );
        if (branch.protected) throw new KodaError('git.protected_branch');
        if (!branch.can_push) throw new KodaError('guardrail.denied');
      },
      accountId: c.accountId,
      origin: c.origin,
      signal: c.signal,
    });
    return { sha: a.sha };
  },
);
export const gitlabTools = {
  list_repositories: operation(
    z.strictObject({}),
    z.array(z.object({ id: identifier, path_with_namespace: label })),
    (c) => new Projects(gitlab(c)).all({ membership: true }),
  ),
  list_merge_requests: operation(z.strictObject(project), z.array(issue), (c, a) =>
    new MergeRequests(gitlab(c)).all({ projectId: a.project }),
  ),
  list_issues: operation(z.strictObject(project), z.array(issue), (c, a) =>
    new Issues(gitlab(c)).all({ projectId: a.project }),
  ),
  get_diff: operation(
    z.strictObject(item),
    z.array(z.object({ new_path: z.string().max(1024), diff: z.string().max(200_000) })),
    (c, a) => new MergeRequests(gitlab(c)).allDiffs(a.project, a.iid),
  ),
  list_pipelines: operation(z.strictObject(project), z.array(pipeline), (c, a) =>
    new Pipelines(gitlab(c)).all(a.project),
  ),
  get_file: operation(z.strictObject({ ...project, path, ref: label }), content, (c, a) =>
    new RepositoryFiles(gitlab(c)).show(a.project, a.path, a.ref),
  ),
  create_merge_request: operation(
    z.strictObject({ ...project, source: label, target: label, title: label }),
    issue,
    (c, a) => new MergeRequests(gitlab(c)).create(a.project, a.source, a.target, a.title),
    (d) => String(d.iid),
  ),
  update_merge_request: operation(z.strictObject({ ...item, title: label }), issue, (c, a) =>
    new MergeRequests(gitlab(c)).edit(a.project, a.iid, { title: a.title }),
  ),
  comment_issue: operation(
    z.strictObject({ ...item, body: message }),
    created,
    (c, a) => new IssueNotes(gitlab(c)).create(a.project, a.iid, a.body),
    (d) => d.id,
  ),
  review_merge_request: operation(
    z.strictObject({
      ...item,
      sha: objectId,
      action: z.literal('approve'),
    }),
    z.object({ approved: z.boolean() }),
    async (c, a) => {
      await verifyFormat(c, a.project, a.sha);
      const actor = await identity(c);
      const current = parse(
        z.object({ iid: z.literal(a.iid), author: z.object({ id: identifier }), sha: objectId }),
        await new MergeRequests(gitlab(c)).show(a.project, a.iid),
      );
      if (current.author.id === actor.externalId) throw new KodaError('forge.cannot_review_own');
      if (current.sha !== a.sha) throw new KodaError('forge.head_changed');
      return new MergeRequestApprovals(gitlab(c)).approve(a.project, a.iid, { sha: a.sha });
    },
  ),
  rerun_pipeline: operation(z.strictObject({ ...project, pipeline: positive }), pipeline, (c, a) =>
    new Pipelines(gitlab(c)).retry(a.project, a.pipeline),
  ),
};
