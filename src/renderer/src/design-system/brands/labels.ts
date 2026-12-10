import type { ProviderBrand } from '@/domain';

export type IntegrationBrand =
  | 'github'
  | 'gitlab'
  | 'linear'
  | 'jira'
  | 'slack'
  | 'discord'
  | 'gmail'
  | 'google-calendar'
  | 'google-drive'
  | 'notion'
  | 'figma'
  | 'sentry'
  | 'vercel'
  | 'postgres'
  | 'stripe'
  | 'telegram'
  | 'mcp'
  | 'webhook';

const names: Record<ProviderBrand | IntegrationBrand, string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  google: 'Google',
  xai: 'xAI',
  openrouter: 'OpenRouter',
  ollama: 'Ollama',
  mistral: 'Mistral',
  deepseek: 'DeepSeek',
  custom: 'Custom',
  github: 'GitHub',
  gitlab: 'GitLab',
  linear: 'Linear',
  jira: 'Jira',
  slack: 'Slack',
  discord: 'Discord',
  gmail: 'Gmail',
  'google-calendar': 'Google Calendar',
  'google-drive': 'Google Drive',
  notion: 'Notion',
  figma: 'Figma',
  sentry: 'Sentry',
  vercel: 'Vercel',
  postgres: 'Postgres',
  stripe: 'Stripe',
  telegram: 'Telegram',
  mcp: 'MCP',
  webhook: 'Webhook',
};

/** Human name of a provider or integration brand, for accessible labels. */
export function brandLabel(brand: string): string {
  if (brand in names) return names[brand as keyof typeof names];
  return brand
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(' ');
}
