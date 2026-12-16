import * as z from 'zod';
import {
  Projects,
  Issues,
  IssueNotes,
  MergeRequestApprovals,
  MergeRequests,
  Pipelines,
  RepositoryFiles,
} from '@gitbeaker/rest';
import { gitlab } from './forge';
import { identifier, label } from './identity';
import { content, created, message, operation, path, positive } from './operation';
const project = { project: positive };
const item = { ...project, iid: positive };
const issue = z.object({ iid: positive, title: z.string().max(1024), state: label });
const pipeline = z.object({ id: identifier, status: label });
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
      sha: z.string().regex(/^[a-f0-9]{40}$/),
      action: z.literal('approve'),
    }),
    z.object({ approved: z.boolean() }),
    (c, a) => new MergeRequestApprovals(gitlab(c)).approve(a.project, a.iid, { sha: a.sha }),
  ),
  rerun_pipeline: operation(z.strictObject({ ...project, pipeline: positive }), pipeline, (c, a) =>
    new Pipelines(gitlab(c)).retry(a.project, a.pipeline),
  ),
};
