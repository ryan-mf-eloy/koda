import type { SourceDefinition } from '../../work/intake';
import { gmailSource } from './gmail';
import { jiraSource } from './jira';
import { linearSource } from './linear';
import type { AccountEventDeps } from './ports';
import { sentrySource } from './sentry';
import { slackSource } from './slack';
import { stripeSource } from './stripe';

/** `core/integrations/events`: the account sources of L18 §5.7.1. */
export { fetchGoogleKeys } from './google-keys';
export { createdIdPath } from './created';
export type { AccountEventDeps } from './ports';
export { eventApiProbe } from './probe';
export { trackerHttp } from './trackers';

/**
 * The sources of §5.7.1 that nothing reads yet. The picker lists them for a connected account and
 * offers no event, so nobody can save a trigger that would never start.
 */
const LISTED = [
  'notion',
  'asana',
  'clickup',
  'pagerduty',
  'intercom',
  'hubspot',
  'airtable',
  'google-calendar',
  'google-drive',
  'youtube',
  'trello',
  'dropbox',
  'zoom',
  'shopify',
  'vercel',
  'whatsapp',
  'discord',
  'postgres',
] as const;
/** The API of these takes a credential of its own (L16 §5.13). */
const OWN_CREDENTIAL = new Set<string>([
  'notion',
  'asana',
  'clickup',
  'pagerduty',
  'intercom',
  'hubspot',
  'airtable',
  'vercel',
]);

export function accountSources(deps: AccountEventDeps): SourceDefinition[] {
  return [
    linearSource(deps),
    jiraSource(deps),
    slackSource(deps),
    sentrySource(deps),
    gmailSource(deps),
    stripeSource(deps),
    ...LISTED.map((source): SourceDefinition => ({
      source,
      events: [],
      paths: { poll: false, webhook: false },
      ...(OWN_CREDENTIAL.has(source)
        ? {
            needs: (accountId: string) =>
              deps.credentials.hasApi(accountId) ? undefined : ('api-credential' as const),
          }
        : {}),
    })),
  ];
}
