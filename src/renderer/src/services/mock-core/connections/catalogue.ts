import { isId } from '@koda/contracts/ids';
import type {
  ConnectMethod,
  ConnectMethodType,
  IntegrationView,
  IntegrationGrantView,
  IntegrationActivityView,
  IntegrationAccountView,
} from '@koda/contracts/entities/integrations';
import { summarizeAccounts } from '../../../domain/integration-summary';
import { integrations } from '../../../mocks/integrations';
import { fixtureId, fail } from '../kernel';

const methods: Record<string, ConnectMethodType[]> = {
  github: ['cli', 'device', 'token'],
  gitlab: ['cli', 'device', 'token'],
  linear: ['oauth-mcp', 'token'],
  jira: ['oauth-mcp'],
  confluence: ['oauth-mcp'],
  slack: ['byo-oauth', 'token'],
  notion: ['oauth-mcp'],
  figma: ['none'],
  sentry: ['oauth-mcp', 'token'],
  stripe: ['oauth-mcp', 'token'],
  telegram: ['token'],
  supabase: ['oauth-mcp', 'token'],
  cloudflare: ['oauth-mcp', 'token'],
  datadog: ['oauth-mcp', 'token', 'token'],
  'hugging-face': ['token'],
  docker: ['none'],
  asana: ['byo-oauth'],
  clickup: ['oauth-mcp'],
  airtable: ['oauth-mcp', 'token'],
  intercom: ['oauth-mcp', 'byo-oauth', 'token'],
  pagerduty: ['oauth-mcp', 'token'],
  mongodb: ['connection-string'],
  redis: ['connection-string'],
  hubspot: ['byo-oauth'],
  zapier: ['oauth-mcp', 'secret-url'],
  vercel: ['oauth-mcp', 'token'],
  discord: ['token'],
  whatsapp: ['token'],
  postgres: ['connection-string'],
  bitbucket: ['oauth-mcp', 'byo-oauth', 'token'],
  trello: ['authorize-token', 'authorize-token'],
  zoom: ['oauth-pkce', 'byo-oauth', 'client-credentials'],
  youtube: ['oauth-pkce', 'byo-oauth', 'token'],
  shopify: ['client-credentials', 'token'],
  webhook: [],
};
const native = [
  'github',
  'gitlab',
  'gmail',
  'google-calendar',
  'google-drive',
  'youtube',
  'postgres',
  'trello',
  'dropbox',
  'microsoft',
  'zoom',
  'shopify',
];
function kindOf(id: string): IntegrationView['kind'] {
  if (native.includes(id)) return 'native';
  if (['telegram', 'discord', 'whatsapp'].includes(id)) return 'bridge';
  if (['figma', 'docker', 'mongodb', 'redis'].includes(id)) return 'local-mcp';
  return id === 'webhook' ? 'link' : 'remote-mcp';
}
function deliveryOf(id: string, kind: IntegrationView['kind']) {
  if (kind === 'link' || kind === 'bridge') return 'M7';
  return kind === 'native' && !['github', 'gitlab'].includes(id) ? 'M6' : 'M5';
}

function field(name: string, secret = true) {
  return { name, secret, required: true, label: { key: 'integrations.field', params: { name } } };
}
function fields(id: string, type: ConnectMethodType, alternative: boolean) {
  if (id === 'datadog' && alternative) return [field('token'), field('applicationKey')];
  if (id === 'trello' && alternative) return [field('apiKey'), field('token')];
  switch (type) {
    case 'byo-oauth':
    case 'client-credentials':
      return [field('clientId', false), field('clientSecret')];
    case 'token':
    case 'authorize-token':
      return [field('token')];
    case 'connection-string':
      return [field('connectionString')];
    case 'secret-url':
      return [field('url')];
    default:
      return [];
  }
}
export type Entry = {
  view: IntegrationView;
  grants: IntegrationGrantView[];
  methods: ConnectMethod[];
  activity: IntegrationActivityView[];
};
export function seedCatalogue(demo: boolean) {
  const entries = new Map<string, Entry>();
  const rows: typeof integrations = [
    ...integrations,
    {
      id: 'microsoft',
      brand: 'microsoft',
      name: 'Microsoft',
      category: 'productivity',
      description: 'OneDrive and SharePoint',
      accounts: [],
      scopes: [],
      status: 'available',
      agentIds: [],
    },
  ];
  for (const row of rows) {
    const { id, name, brand, category, description } = row;
    const kind = kindOf(id),
      delivery = deliveryOf(id, kind);
    const types: ConnectMethodType[] = methods[id] ?? ['oauth-pkce', 'byo-oauth'];
    const available = delivery !== 'M7';
    const accounts: IntegrationAccountView[] = !demo
      ? []
      : row.accounts.map((a) => ({
          id: fixtureId('acc', a.id),
          name: a.name,
          handle: a.handle,
          status: a.status,
          connectedAt: a.connectedAt,
          isDefault: a.isDefault,
          agentIds: a.agentIds.map((slug) => fixtureId('agt', slug)),
          method: types.find((t) => t !== 'cli') ?? 'none',
          allowOnHosts: false,
          apiCredentialSet: false,
          apiScopes: [],
        }));
    const summary = summarizeAccounts(accounts);
    const view: IntegrationView = {
      id,
      name,
      brand,
      category,
      description,
      ...summary,
      agentIds: summary.agentIds.filter((id) => isId('agt', id)),
      kind,
      delivery,
      available,
      verification: 'unverified',
      multiAccount: kind !== 'local-mcp' && kind !== 'link',
      scopes: structuredClone(row.scopes),
      recommended: row.recommended,
    };
    const first = view.accounts[0];
    const activity: IntegrationActivityView[] = first
      ? (row.activity ?? []).map((a) => ({
          id: fixtureId('iac', a.id),
          accountId: first.id,
          integrationId: id,
          agentId: fixtureId('agt', a.agentId),
          action: { key: 'agent.activity.tool', params: { tool: a.action } },
          at: a.at,
          result: a.result,
        }))
      : [];
    entries.set(id, {
      view,
      activity,
      methods: types.map((type, index) => ({
        type,
        fields: fields(id, type, types.indexOf(type) !== index),
        available,
        ...(available ? {} : { reason: { key: 'integrations.delivery_pending' } }),
      })),
      grants: view.agentIds.map((agentId) => ({
        agentId,
        access: 'read',
        askFirst: true,
        replyInPlace: false,
      })),
    });
  }
  return entries;
}
export function account(entry: Entry, id: string) {
  return (
    entry.view.accounts.find((item) => item.id === id) ?? fail('integrations.account_not_found')
  );
}
