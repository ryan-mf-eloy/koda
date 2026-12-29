import * as z from 'zod';
import { KodaError } from '../../kernel';
import { clauseOf, quoted } from './jira-jql';
import { ISSUE_FIELDS, jiraIssue, JiraCommentSchema, JiraIssueSchema } from './jira-issue';
import { mcpReader, type McpRead } from './mcp-answer';
import { keyIn } from './parse';
import type { FoundIssue, SourceDirectory } from './ports';

/**
 * Jira over Atlassian's MCP server (L17 §5.10.8): `getJiraIssue` and `searchJiraIssuesUsingJql`,
 * whose documented answers are those of the REST API. A shape that differs is refused as a whole.
 */

const FIELDS = [...ISSUE_FIELDS.split(','), 'comment'];
const Site = z.object({ self: z.url({ protocol: /^https$/ }) });
const Issue = JiraIssueSchema.and(Site).and(
  z.object({
    fields: z.object({
      comment: z.object({ comments: z.array(JiraCommentSchema) }).optional(),
      project: z.object({ name: z.string().optional() }),
    }),
  }),
);
const Found = z.object({
  issues: z.union([z.array(Issue), z.object({ nodes: z.array(Issue) }).transform((i) => i.nodes)]),
});
type Issue = z.infer<typeof Issue>;

/** Only an address of the site itself tells which one it is. */
function siteOf({ self }: Issue): string {
  const { host } = new URL(self);
  if (!/^[a-z0-9][a-z0-9-]*\.atlassian\.net$/i.test(host))
    throw new KodaError('tasks.external_unparseable');
  return host.toLowerCase();
}
const issueOf = (issue: Issue) =>
  jiraIssue(siteOf(issue), issue, issue.fields.comment?.comments.slice(-50) ?? []);

export function jiraMcp(read: McpRead): SourceDirectory {
  const ask = mcpReader(read);
  const search = async (accountId: string, jql: string, limit: number, signal: AbortSignal) =>
    (
      await ask(
        Found,
        accountId,
        'searchJiraIssuesUsingJql',
        { jql, maxResults: limit, fields: FIELDS },
        signal,
      )
    ).issues;
  return {
    // The two tools name neither, and a link without pushes needs neither.
    self: () => Promise.resolve({ id: '', name: '', siteId: '' }),
    async scope(accountId, id, signal) {
      const jql = `project = ${quoted(id)} ORDER BY updated DESC`;
      const issues = await search(accountId, jql, 50, signal);
      const project = issues[0]?.fields.project;
      const states = new Map(
        issues.map(({ fields: { status } }) => [
          status.id,
          { id: status.id, name: status.name, type: status.statusCategory.key },
        ]),
      );
      const users = new Map(
        issues.flatMap(({ fields: { assignee } }) =>
          assignee ? [[assignee.accountId, assignee.displayName] as const] : [],
        ),
      );
      return {
        id: project?.id ?? id,
        name: project?.name ?? id,
        states: [...states.values()],
        users: [...users].map(([userId, name]) => ({ id: userId, name })),
      };
    },
    read: async (accountId, issueIdOrKey, signal) =>
      issueOf(
        await ask(
          Issue,
          accountId,
          'getJiraIssue',
          { issueIdOrKey, fields: FIELDS, expand: 'changelog' },
          signal,
        ),
      ),
    async find(accountId, { text, scopeId, limit }, signal) {
      const key = keyIn(text);
      const words = text.trim();
      const clauses = [
        ...(scopeId === undefined ? [] : [`project = ${quoted(scopeId)}`]),
        ...(key !== undefined
          ? [`key = ${quoted(key)}`]
          : words === ''
            ? []
            : [`text ~ ${quoted(words)}`]),
      ];
      const where = clauses.length > 0 ? clauses.join(' AND ') : 'updated >= -365d';
      const order = words === '' ? 'created' : 'updated';
      const issues = await search(accountId, `${where} ORDER BY ${order} DESC`, limit, signal);
      return issues.slice(0, limit).map((issue): FoundIssue => {
        const { id, ref, title, url, state } = issueOf(issue);
        return { id, ref, key: issue.key, title, url, state: state.name };
      });
    },
    async checkFilter(accountId, scopeId, filter, signal) {
      const clause = clauseOf(filter);
      if (clause !== '')
        await search(accountId, `project = ${quoted(scopeId)} AND (${clause})`, 1, signal);
    },
    async matches(accountId, issue, filter, signal) {
      const clause = clauseOf(filter);
      if (clause === '') return true;
      const jql = `id = ${quoted(issue.id)} AND (${clause})`;
      return (await search(accountId, jql, 1, signal)).some(({ id }) => id === issue.id);
    },
  };
}
