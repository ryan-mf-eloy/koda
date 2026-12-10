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

/** Model families that have their own logo (a product mark, not the provider's). */
export type ModelFamily =
  'claude' | 'gpt' | 'grok' | 'gemini' | 'gemma' | 'llama' | 'qwen' | 'deepseek' | 'mistral';

const names: Record<ProviderBrand | IntegrationBrand | ModelFamily, string> = {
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
  claude: 'Claude',
  gpt: 'GPT',
  grok: 'Grok',
  gemini: 'Gemini',
  gemma: 'Gemma',
  llama: 'Llama',
  qwen: 'Qwen',
};

/** Human name of a provider, model family or integration brand, for accessible labels. */
export function brandLabel(brand: string): string {
  if (brand in names) return names[brand as keyof typeof names];
  if (brand.startsWith('mcp-')) return `MCP ${brand.slice(4)}`;
  return brand
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(' ');
}
