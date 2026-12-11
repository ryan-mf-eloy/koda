import type { Model, ModelDefaults, Provider, ProviderCredential, UsageWindow } from '@/domain';
import { HOUR, DAY } from './time';

const descriptions: Record<string, string> = {
  'claude-opus-5-5':
    'The most capable Claude model. Best for long agentic coding sessions and hard reasoning.',
  'claude-sonnet-5-5': 'Strong all-rounder with a great balance of speed, quality and cost.',
  'claude-haiku-5-5': 'Fast and cheap. Good for titles, summaries, routing and quick edits.',
  'gpt-6-astra': 'OpenAI flagship with native audio, strong at code review and analysis.',
  'gpt-6-mini': 'Small, fast GPT model for background chores and classification.',
  'grok-4.7': 'Grok flagship with real-time web knowledge. Good for research.',
  'grok-4.7-fast': 'Low-latency Grok for short tool-calling loops.',
  'gemini-3.5-pro': 'Huge 2M context and multimodal input: whole repos, long PDFs, video.',
  'gemini-3.5-flash': 'Fast multimodal model with a 1M context window.',
  'deepseek/deepseek-v4': 'Open-weights reasoning model served through OpenRouter.',
  'meta-llama/llama-4-maverick': 'Open multimodal model with a 1M context, via OpenRouter.',
  'qwen3-coder:32b': 'Local coding model. Runs on your machine; nothing leaves it.',
  'llama4:8b': 'Small local model for quick drafts and offline work.',
  'mistral-large-3': 'Mistral flagship with strong multilingual output.',
  'codestral-3': 'Mistral model tuned for code completion and edits.',
  'deepseek-v4': 'DeepSeek reasoning model, very low price per token.',
  'deepseek-v4-chat': 'DeepSeek chat model for everyday tasks.',
};

const m = (
  providerId: string,
  id: string,
  name: string,
  tier: Model['tier'],
  contextWindow: number,
  inputPricePerMTok: number,
  outputPricePerMTok: number,
  capabilities: Model['capabilities'],
  enabled = true,
): Model => ({
  id,
  providerId,
  name,
  slug: id,
  tier,
  contextWindow,
  inputPricePerMTok,
  outputPricePerMTok,
  capabilities,
  enabled,
  description: descriptions[id],
  efforts: capabilities.includes('reasoning') ? ['low', 'medium', 'high', 'max'] : [],
  available: true,
  profileSource: tier === 'local' ? 'local-server' : 'catalogue',
  kind: 'chat',
});

/** UI-phase provider fixture; `provider()` fills the L04 §9.1 fields (R-a replaces this seed). */
type ProviderSeed = Omit<
  Provider,
  | 'plan'
  | 'usage'
  | 'credentials'
  | 'usageState'
  | 'enabled'
  | 'removable'
  | 'maxInFlight'
  | 'maxConcurrentRuns'
> & { plan?: string; usage: Omit<UsageWindow, 'stale'>[] };

function credentials(seed: ProviderSeed): ProviderCredential[] {
  if (seed.status === 'disconnected') return [];
  const kind = seed.auth === 'subscription' ? 'cli' : seed.auth === 'local' ? 'local' : 'api-key';
  return [
    {
      id: `${seed.id}-default`,
      connectionId: seed.id,
      kind,
      label: kind === 'cli' ? 'System login' : kind === 'local' ? 'Local server' : 'API key',
      ...(seed.maskedKey ? { masked: seed.maskedKey } : {}),
      status: seed.status === 'error' ? 'error' : 'ok',
      isDefault: true,
      rotateOnLimit: false,
      ...(seed.plan ? { plan: { name: seed.plan, monthlyUsd: null, nameSource: 'user' } } : {}),
    },
  ];
}

const provider = ({ plan, usage, ...seed }: ProviderSeed): Provider => ({
  ...seed,
  ...(plan ? { plan: { name: plan, monthlyUsd: null, nameSource: 'user' } } : {}),
  usage: usage.map((window) => ({ ...window, stale: false })),
  credentials: credentials({ ...seed, usage, ...(plan ? { plan } : {}) }),
  usageState:
    usage.length > 0 ? 'reported' : seed.auth === 'subscription' ? 'unknown' : 'not-applicable',
  enabled: true,
  removable: seed.brand === 'custom',
  maxInFlight: 4,
  maxConcurrentRuns: seed.auth === 'subscription' ? 2 : 4,
});

const seeds: ProviderSeed[] = [
  {
    id: 'anthropic',
    brand: 'anthropic',
    name: 'Anthropic',
    description: 'Claude models for reasoning, coding and long-running agents.',
    status: 'connected',
    auth: 'subscription',
    plan: 'Max 20x',
    usage: [
      { id: '5h', label: '5h', used: 0.42, resetsInSeconds: 2 * HOUR * 60 + 48 * 60 },
      { id: 'week', label: 'Weekly', used: 0.59, resetsInSeconds: (4 * DAY + 6 * HOUR) * 60 },
      {
        id: 'opus-week',
        label: 'Opus weekly',
        used: 0.83,
        resetsInSeconds: (4 * DAY + 6 * HOUR) * 60,
      },
    ],
    models: [
      m('anthropic', 'claude-opus-5-5', 'Claude Opus 5.5', 'flagship', 1_000_000, 5, 25, [
        'vision',
        'tools',
        'reasoning',
        'code',
      ]),
      m('anthropic', 'claude-sonnet-5-5', 'Claude Sonnet 5.5', 'balanced', 1_000_000, 3, 15, [
        'vision',
        'tools',
        'reasoning',
        'code',
      ]),
      m('anthropic', 'claude-haiku-5-5', 'Claude Haiku 5.5', 'fast', 200_000, 1, 5, [
        'vision',
        'tools',
        'fast',
      ]),
    ],
  },
  {
    id: 'openai',
    brand: 'openai',
    name: 'OpenAI',
    description: 'GPT models and Codex for coding agents.',
    status: 'connected',
    auth: 'api-key',
    maskedKey: 'sk-proj-…9c1e',
    usage: [
      { id: '5h', label: '5h', used: 0.48, resetsInSeconds: (3 * HOUR + 12) * 60 },
      { id: 'week', label: 'Weekly', used: 0.63, resetsInSeconds: (1 * DAY + 9 * HOUR) * 60 },
    ],
    models: [
      m('openai', 'gpt-6-astra', 'GPT-6 Astra', 'flagship', 400_000, 4, 20, [
        'vision',
        'tools',
        'reasoning',
        'code',
        'audio',
      ]),
      m('openai', 'gpt-6-mini', 'GPT-6 mini', 'fast', 400_000, 0.4, 1.6, [
        'vision',
        'tools',
        'fast',
      ]),
    ],
  },
  {
    id: 'xai',
    brand: 'xai',
    name: 'xAI',
    description: 'Grok models with real-time knowledge.',
    status: 'connected',
    auth: 'api-key',
    maskedKey: 'xai-…77ab',
    usage: [
      { id: 'week', label: 'Weekly', used: 0.24, resetsInSeconds: (3 * DAY + 4 * HOUR) * 60 },
    ],
    models: [
      m('xai', 'grok-4.7', 'Grok 4.7', 'flagship', 256_000, 3, 15, [
        'vision',
        'tools',
        'reasoning',
        'code',
      ]),
      m(
        'xai',
        'grok-4.7-fast',
        'Grok 4.7 Fast',
        'fast',
        256_000,
        0.3,
        1.2,
        ['tools', 'fast'],
        false,
      ),
    ],
  },
  {
    id: 'google',
    brand: 'google',
    name: 'Google',
    description: 'Gemini models with large context and multimodal input.',
    status: 'disconnected',
    auth: 'api-key',
    usage: [],
    models: [
      m(
        'google',
        'gemini-3.5-pro',
        'Gemini 3.5 Pro',
        'flagship',
        2_000_000,
        2.5,
        12,
        ['vision', 'tools', 'reasoning', 'audio'],
        false,
      ),
      m(
        'google',
        'gemini-3.5-flash',
        'Gemini 3.5 Flash',
        'fast',
        1_000_000,
        0.2,
        0.8,
        ['vision', 'tools', 'fast'],
        false,
      ),
    ],
  },
  {
    id: 'openrouter',
    brand: 'openrouter',
    name: 'OpenRouter',
    description: 'One key for hundreds of models from many providers.',
    status: 'error',
    auth: 'api-key',
    maskedKey: 'sk-or-…e02d',
    usage: [],
    models: [
      m(
        'openrouter',
        'deepseek/deepseek-v4',
        'DeepSeek V4',
        'balanced',
        128_000,
        0.5,
        2,
        ['tools', 'reasoning', 'code'],
        false,
      ),
      m(
        'openrouter',
        'meta-llama/llama-4-maverick',
        'Llama 4 Maverick',
        'balanced',
        1_000_000,
        0.2,
        0.6,
        ['vision', 'tools'],
        false,
      ),
    ],
  },
  {
    id: 'ollama',
    brand: 'ollama',
    name: 'Ollama',
    description: 'Run open models locally. Nothing leaves your machine.',
    status: 'connected',
    auth: 'local',
    baseUrl: 'http://localhost:11434',
    usage: [],
    models: [
      m('ollama', 'qwen3-coder:32b', 'Qwen3 Coder 32B', 'local', 128_000, 0, 0, ['tools', 'code']),
      m('ollama', 'llama4:8b', 'Llama 4 8B', 'local', 64_000, 0, 0, ['tools', 'fast'], false),
    ],
  },
  {
    id: 'mistral',
    brand: 'mistral',
    name: 'Mistral',
    description: 'European models with strong multilingual and code output.',
    status: 'disconnected',
    auth: 'api-key',
    usage: [],
    models: [
      m(
        'mistral',
        'mistral-large-3',
        'Mistral Large 3',
        'flagship',
        256_000,
        2,
        6,
        ['tools', 'reasoning', 'code'],
        false,
      ),
      m(
        'mistral',
        'codestral-3',
        'Codestral 3',
        'fast',
        256_000,
        0.3,
        0.9,
        ['code', 'fast'],
        false,
      ),
    ],
  },
  {
    id: 'deepseek',
    brand: 'deepseek',
    name: 'DeepSeek',
    description: 'Reasoning models at a very low price per token.',
    status: 'disconnected',
    auth: 'api-key',
    usage: [],
    models: [
      m(
        'deepseek',
        'deepseek-v4',
        'DeepSeek V4',
        'balanced',
        128_000,
        0.28,
        1.1,
        ['tools', 'reasoning', 'code'],
        false,
      ),
      m(
        'deepseek',
        'deepseek-v4-chat',
        'DeepSeek V4 Chat',
        'fast',
        128_000,
        0.14,
        0.56,
        ['tools', 'fast'],
        false,
      ),
    ],
  },
];

export const providers: Provider[] = seeds.map(provider);

export const models: Model[] = providers.flatMap((item) => item.models);

export const modelDefaults: ModelDefaults = {
  chat: 'claude-sonnet-5-5',
  coding: 'claude-opus-5-5',
  fast: 'claude-haiku-5-5',
  title: 'gpt-6-mini',
  fallback: { modelId: null, enabled: true, allowCrossing: false },
  effort: 'medium',
};
