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

/** One signed-in account of an integration (a GitHub user or org, a Slack workspace, a mailbox). */
export interface IntegrationAccount {
  id: ID;
  /** Person, workspace or organisation, e.g. "Acme" or "Maya Costa". */
  name: string;
  /** Handle, email or domain shown under the name, e.g. "maya@acme.dev", "acme.slack.com". */
  handle: string;
  /** Picture; initials of `name` when missing. */
  avatarUrl?: string;
  /** `expired`: the token needs a new sign-in. `error`: the service rejected the account. */
  status: 'connected' | 'expired' | 'error';
  connectedAt: ISODate;
  /** Agents allowed to act through this account. */
  agentIds: ID[];
  /** Used when an agent doesn't pick an account. Exactly one per connected integration. */
  isDefault: boolean;
}

export interface Integration {
  id: ID;
  name: string;
  /** Key used by BrandIcon. */
  brand: string;
  category: IntegrationCategory;
  description: string;
  /** Every signed-in account, default first. Empty when not connected. */
  accounts: IntegrationAccount[];
  /**
   * Summary of `accounts`: `available` with none, `needs-attention` when any account is expired
   * or failing, else `connected`.
   */
  status: 'connected' | 'available' | 'needs-attention';
  /** Summary: the default account as "name · handle". */
  account?: string;
  scopes: IntegrationScope[];
  /** Summary: agents that may use any of the accounts. */
  agentIds: ID[];
  /** Summary: when the first account was connected. */
  connectedAt?: ISODate;
  /** Suggested in "Recommended for you" while not connected. */
  recommended?: boolean;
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

/**
 * A `settings.shortcuts` item as the UI holds it (L26 §5.4, §9 R18; schema `rpc/settings.ts`).
 * The catalogue fields are optional until `ShortcutsSection` reads `settings.shortcuts` (L30 §5.3:
 * the mock data has none of them); `label` stays for the mock adapter until then.
 */
export interface Shortcut {
  id: ID;
  group: 'general' | 'navigation' | 'chat' | 'code' | 'global';
  /** `shortcutLabels.<id>` in the settings namespace. */
  labelKey?: string;
  /** The catalogue default per platform (`shortcuts.ts`). */
  defaultKeys?: { mac: string[]; other: string[] };
  /** Where the binding fires. */
  context?: 'any' | 'chat' | 'code' | 'composer';
  /** `global` = registered with the OS by main (works when Koda is in the background). */
  scope?: 'app' | 'global';
  /** Effective keys in mac notation; rendered per platform by <Kbd>. e.g. ["mod", "K"]. */
  keys: string[];
  /** @deprecated UI-phase English fallback; use `labelKey`. Removed when the mock is. */
  label: string;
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
