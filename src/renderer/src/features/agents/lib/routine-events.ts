/** Events a routine can listen to, per integration. Ids are the provider's event names. */
export const routineEvents: Record<string, string[]> = {
  github: [
    'issue.opened',
    'pull_request.opened',
    'pull_request.review_requested',
    'check_suite.failed',
    'workflow_run.failed',
    'release.created',
  ],
  slack: ['app_mention', 'message.channels'],
  linear: ['issue.created', 'issue.assigned'],
  gmail: ['message.received'],
  sentry: ['issue.created', 'issue.regressed'],
  figma: ['file.comment'],
  notion: ['page.updated'],
  vercel: ['deployment.error'],
};

/** i18n-safe key for an event id (i18next uses dots as separators). */
export const eventKey = (event: string) => event.replace(/\./g, '_');

/** A stable, fake webhook URL for a routine. */
export function webhookUrl(agentId: string, routineId: string): string {
  let hash = 0;
  for (const char of `${agentId}:${routineId}`) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `https://hooks.koda.dev/r/${agentId}/${hash.toString(36)}${routineId.slice(-4)}`;
}
