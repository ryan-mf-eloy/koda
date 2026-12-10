import type { Model, ModelDefaults, Provider } from '@/domain';
import { HOUR, DAY } from './time';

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
});

export const providers: Provider[] = [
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
];

export const models: Model[] = providers.flatMap((provider) => provider.models);

export const modelDefaults: ModelDefaults = {
  chat: 'claude-sonnet-5-5',
  coding: 'claude-opus-5-5',
  fast: 'claude-haiku-5-5',
  title: 'gpt-6-mini',
};
