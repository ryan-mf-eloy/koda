import type { ID, ISODate } from './common';

export type ProviderBrand =
  | 'anthropic'
  | 'openai'
  | 'google'
  | 'xai'
  | 'openrouter'
  | 'ollama'
  | 'mistral'
  | 'deepseek'
  /** A hand-added endpoint (OpenAI-compatible API or a local server such as LM Studio). */
  | 'custom';

export interface UsageWindow {
  id: ID;
  /** "5h", "Weekly", "Opus weekly"… */
  label: string;
  /** 0–1. */
  used: number;
  resetsInSeconds: number;
}

export interface Model {
  id: ID;
  providerId: ID;
  name: string;
  /** API identifier, rendered in mono. */
  slug: string;
  contextWindow: number;
  inputPricePerMTok: number;
  outputPricePerMTok: number;
  capabilities: ('vision' | 'tools' | 'reasoning' | 'audio' | 'code' | 'fast')[];
  enabled: boolean;
  tier: 'flagship' | 'balanced' | 'fast' | 'local';
  /** One or two sentences on what the model is good at. */
  description?: string;
}

export interface Provider {
  id: ID;
  brand: ProviderBrand;
  name: string;
  description: string;
  status: 'connected' | 'disconnected' | 'error';
  auth: 'api-key' | 'subscription' | 'local';
  /** Masked key, e.g. "sk-ant-…4f2a". */
  maskedKey?: string;
  baseUrl?: string;
  plan?: string;
  usage: UsageWindow[];
  models: Model[];
}

/** Which model each kind of work uses by default. */
export interface ModelDefaults {
  chat: ID;
  coding: ID;
  fast: ID;
  title: ID;
}

export type IntegrationCategory =
  'code' | 'communication' | 'productivity' | 'data' | 'design' | 'project' | 'mcp';

export interface IntegrationScope {
  id: ID;
  label: string;
  description: string;
  granted: boolean;
  /** Lets agents change or send things on the user's behalf. */
  risky?: boolean;
}

/** One tool call an agent made through an integration. */
export interface IntegrationActivity {
  id: ID;
  agentId: ID;
  /** Tool or action, e.g. "Opened pull request #412". */
  action: string;
  at: ISODate;
  result: 'success' | 'failure' | 'pending';
}

export interface Integration {
  id: ID;
  name: string;
  /** Key used by BrandIcon. */
  brand: string;
  category: IntegrationCategory;
  description: string;
  status: 'connected' | 'available' | 'needs-attention';
  account?: string;
  scopes: IntegrationScope[];
  agentIds: ID[];
  connectedAt?: ISODate;
  popular?: boolean;
  /** How the user connects it. Default `oauth`. */
  auth?: 'oauth' | 'api-key';
  /** Most recent tool calls, newest first. */
  activity?: IntegrationActivity[];
}

export interface McpServer {
  id: ID;
  name: string;
  transport: 'stdio' | 'http';
  /** Command or URL. */
  endpoint: string;
  status: 'running' | 'stopped' | 'error';
  toolCount: number;
  error?: string;
  /** Names of the tools the server exposes. */
  tools?: string[];
  env?: { key: string; value: string }[];
}

export interface Shortcut {
  id: ID;
  group: 'general' | 'navigation' | 'chat' | 'code';
  label: string;
  /** Keys in mac notation; rendered per platform by <Kbd>. e.g. ["mod", "K"]. */
  keys: string[];
}

export type ThemePreference = 'dark' | 'light' | 'system';
export type Density = 'comfortable' | 'compact';
export type Locale = 'en' | 'pt-BR';

export interface Preferences {
  theme: ThemePreference;
  density: Density;
  locale: Locale;
  reduceMotion: boolean;
  animateMascots: boolean;
  usageDisplay: 'used' | 'remaining';
  statusBarDetail: 'compact' | 'detailed';
  sendWith: 'enter' | 'mod-enter';
  notifications: {
    needsYou: boolean;
    finished: boolean;
    failed: boolean;
    mentions: boolean;
    sounds: boolean;
  };
  telemetry: boolean;
}
