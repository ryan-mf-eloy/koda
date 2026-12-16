import * as z from 'zod';
import { identifier, label, identity, intercomHeaders } from './identity';
import { created, message, operation, positive, slug } from './operation';
import { post } from './request';

const reply = z.strictObject({ conversation: slug, body: message });
function respond(message_type: 'comment' | 'note') {
  return operation(reply, created, async (c, a) => {
    const admin = c.clean(await identity(c));
    const payload = { message_type, type: 'admin', admin_id: admin.externalId, body: a.body };
    return (
      await c.json('/conversations/' + a.conversation + '/reply', {
        ...post(payload),
        headers: { 'Content-Type': 'application/json', ...intercomHeaders },
      })
    ).data;
  });
}
export const intercomTools = {
  search_conversations: operation(
    z.strictObject({ updatedAfter: z.int().nonnegative() }),
    z
      .object({ conversations: z.array(z.object({ id: identifier, state: label })) })
      .transform((d) => d.conversations),
    async (c, a) => {
      const payload = { query: { field: 'updated_at', operator: '>', value: a.updatedAfter } };
      return (
        await c.json('/conversations/search', {
          ...post(payload),
          headers: { 'Content-Type': 'application/json', ...intercomHeaders },
        })
      ).data;
    },
  ),
  reply: respond('comment'),
  add_note: respond('note'),
};
const deployment = z.object({ uid: label, name: label, state: label.optional() });
export const vercelTools = {
  list_deployments: operation(
    z.strictObject({ teamId: slug }),
    z.object({ deployments: z.array(deployment) }).transform((d) => d.deployments),
    async (c, a) => (await c.json('/v7/deployments?teamId=' + a.teamId)).data,
  ),
  redeploy: operation(
    z.strictObject({ teamId: slug, deploymentId: slug, name: slug }),
    created,
    async (c, a) =>
      (
        await c.json(
          '/v13/deployments?teamId=' + a.teamId,
          post({ deploymentId: a.deploymentId, name: a.name }),
        )
      ).data,
    (d) => d.id,
  ),
};
const repo = { workspace: slug, repo: slug };
const pr = z.object({ id: positive, title: label, state: label });
function pulls(a: { workspace: string; repo: string }) {
  return '/2.0/repositories/' + a.workspace + '/' + a.repo + '/pullrequests';
}
export const bitbucketTools = {
  list_pull_requests: operation(
    z.strictObject(repo),
    z.object({ values: z.array(pr) }).transform((d) => d.values),
    async (c, a) => (await c.json(pulls(a))).data,
  ),
  create_pull_request: operation(
    z.strictObject({ ...repo, title: label, source: label, destination: label }),
    pr,
    async (c, a) => {
      const body = {
        title: a.title,
        source: { branch: { name: a.source } },
        destination: { branch: { name: a.destination } },
      };
      return (await c.json(pulls(a), post(body))).data;
    },
    (d) => String(d.id),
  ),
};
