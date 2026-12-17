import * as z from 'zod';
import type { GitToolOwner, ProjectGitTools } from '../code';
import type { ForgeToolName, ForgePolicy } from './agent-ports';
import type { ForgeTarget } from './ports';
import { digest, fail, parse, route, scope } from './protocol';
import type { Pool } from './quota';

const readTools = new Set<ForgeToolName>([
  'pr_list',
  'pr_get',
  'pr_diff',
  'issue_list',
  'issue_get',
  'ci_list',
  'ci_logs',
]);
export const reads = (name: ForgeToolName) => readTools.has(name);

function required(name: ForgeToolName, provider: ForgeTarget['provider']) {
  if (provider === 'bitbucket') {
    if (name.startsWith('issue_') || name === 'ci_rerun') fail('forge.action_unsupported');
    return reads(name) ? 'read' : 'write';
  }
  if (provider === 'gitlab') return reads(name) ? 'read_repository' : 'api';
  return githubScope(name);
}
function githubScope(name: ForgeToolName) {
  if (reads(name)) return 'repo:read';
  if (name.startsWith('issue_')) return 'issues:write';
  if (name.startsWith('ci_')) return 'actions:write';
  return name === 'pr_merge' ? 'pr:merge' : 'pr:write';
}

const account = z.object({
  external_id: z.string(),
  handle: z.string(),
  base_url: z.string().nullable(),
  auth_method: z.enum(['cli', 'token', 'device', 'byo-oauth']),
  granted_scopes: z.string(),
  connected_at: z.int(),
  grant_id: z.string().nullable(),
});

function permits(t: ForgeTarget, name: ForgeToolName, list: string) {
  const held = new Set(list.split(/\s+/).filter(Boolean));
  // Fine-grained tokens can disclose no scopes. Each provider request still needs authorization.
  if (!held.size) return true;
  if (t.provider === 'github')
    return held.has('repo') || (name !== 'ci_dispatch' && held.has('public_repo'));
  if (t.provider === 'gitlab') return held.has('api') || (reads(name) && held.has('read_api'));
  return bitbucketScope(held, name);
}
function bitbucketScope(held: Set<string>, name: ForgeToolName) {
  const group = name.startsWith('ci_') ? 'pipeline' : 'pullrequest';
  const write = !reads(name) && name !== 'pr_comment' && name !== 'pr_reply';
  return (
    held.has(group + ':write') ||
    (!write && held.has(group)) ||
    (held.has('read:' + group + ':bitbucket') &&
      (!write || held.has('write:' + group + ':bitbucket')))
  );
}

function checkMethod(t: ForgeTarget, row: z.infer<typeof account>) {
  const method = row.auth_method;
  const matches =
    t.provider === 'bitbucket'
      ? row.base_url === null && (method === 'byo-oauth' || method === 'token')
      : method !== 'byo-oauth';
  if (!matches || (method === 'device' || method === 'byo-oauth') !== (row.grant_id !== null))
    fail('integrations.account_expired');
}

function principal(pool: Pool, t: ForgeTarget, name: ForgeToolName, agentId: string) {
  const d = pool.deps;
  const raw = d.db.conn
    .prepare(
      `select a.external_id,a.handle,a.base_url,a.auth_method,a.granted_scopes,a.connected_at,a.grant_id
 from integration_accounts a join agents g on g.id=? and g.state not in ('archived','deleting')
 where a.id=? and a.integration_id=? and a.status='connected' and (a.expires_at is null or a.expires_at>?)`,
    )
    .get(agentId, t.accountId, t.provider, d.clock.now());
  if (!raw) fail('integrations.account_expired');
  const row = parse(account, raw);
  checkMethod(t, row);
  const base =
    row.base_url ??
    'https://' + (t.provider === 'bitbucket' ? 'bitbucket.org' : t.provider + '.com');
  if (
    base !== 'https://' + t.host ||
    row.handle !== t.handle ||
    (t.userId && row.external_id !== t.userId)
  )
    fail('integrations.host_not_allowed');
  if (!permits(t, name, row.granted_scopes)) fail('integrations.scope_missing');
  return row;
}

function priorStep(
  pool: Pool,
  owner: GitToolOwner,
  stepId: string,
  name: ForgeToolName,
  accountId: string,
) {
  // Initial admission precedes insertion. A prior step, including an expired approval,
  // can be evaluated only for its original owner, definition and selected account.
  const same = pool.deps.db.conn
    .prepare(
      `select (run_id=? and session_id=? and agent_id=? and tool_name=?
    and integration_account_id is ? and executor='koda') from tool_calls where step_id=?`,
    )
    .pluck()
    .get(owner.runId ?? null, owner.sessionId, owner.agentId, name, accountId, stepId);
  if (same !== undefined && same !== 1) fail('guardrail.denied');
}

function activeGrant(policy: ForgePolicy, t: ForgeTarget, name: ForgeToolName, agentId: string) {
  const { provider: integrationId, accountId } = t;
  const granted = policy.grant(integrationId, agentId);
  if (
    !granted ||
    granted.agentId !== agentId ||
    granted.access === 'off' ||
    (granted.access === 'read' && !reads(name)) ||
    !policy.membership(integrationId, accountId)?.agentIds.includes(agentId)
  )
    fail('guardrail.denied');
  return granted;
}

export function authority(
  pool: Pool,
  git: ProjectGitTools,
  policy: ForgePolicy,
  name: ForgeToolName,
  owner: GitToolOwner,
  stepId?: string,
) {
  const checkout = git.forge?.(owner) ?? fail('tool.unavailable');
  const { repoId, worktreeId } = checkout;
  const t = pool.deps.resolve(repoId, worktreeId) ?? fail('forge.unavailable');
  if (pool.cacheScope(repoId, worktreeId) !== scope(t) || t.repoId !== repoId || t.expired)
    fail('integrations.account_expired');
  const { origin } = route(t);
  const { provider: integrationId, accountId } = t;
  const { agentId } = owner;
  if (stepId) priorStep(pool, owner, stepId, name, accountId);
  const permission = required(name, t.provider);
  const granted = activeGrant(policy, t, name, agentId);
  if (!policy.scopeEnabled(integrationId, permission)) fail('integrations.scope_missing');
  const row = principal(pool, t, name, agentId);
  const grant = {
    ...granted,
    askFirst: granted.askFirst || (name === 'pr_merge' && t.provider === 'bitbucket'),
  };
  const access = { accountId, integrationId, origin, grant };
  return {
    checkout,
    access,
    target: t,
    binding: digest(checkout, scope(t), row, granted, permission),
  };
}
