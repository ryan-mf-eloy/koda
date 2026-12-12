import type { ModelProfile } from '@koda/contracts/entities/model';
import type { PromptMessage, ProviderOptions } from './prompt';

/**
 * Prompt-cache placement (L07 §5.9). `explicit` (Anthropic): breakpoints BP1–BP4 as message-level
 * `providerOptions.anthropic.cacheControl` (the AI SDK applies a message-level marker to its last
 * part), BP1 with TTL `1h` when the profile lists it, at most 4 in all (the provider's maximum).
 * `automatic` (OpenAI, DeepSeek, Google implicit): stable order only; OpenAI gets
 * `promptCacheKey = {agentId}:{sha256(sections 1–9)[0..16]}`. `none`: nothing.
 *
 * m3-verify (settled, docs/testing/verify-log.md): `@ai-sdk/anthropic` 4.0.119 reads
 * `cacheControl: { type: 'ephemeral', ttl?: '5m' | '1h' }` from system messages and from the
 * message-level options of a message's last part, and drops breakpoints past 4
 * (`MAX_CACHE_BREAKPOINTS`); `@ai-sdk/openai` 4.0.133 takes `promptCacheKey` in its provider
 * options.
 */

export const MAX_BREAKPOINTS = 4;

export interface Placement {
  /** Index of the last message of sections 3–9 (BP1), -1 when there is none. */
  bp1: number;
  /** Index of the section 11 message (BP2), -1 when the session has no preamble. */
  bp2: number;
  /** Index of the last message before the current turn's message (BP3), -1 when none. */
  bp3: number;
}

export interface CacheResult {
  messages: PromptMessage[];
  providerOptions: ProviderOptions;
  breakpoints: number;
}

export function placeCache(input: {
  messages: readonly PromptMessage[];
  placement: Placement;
  profile: Pick<ModelProfile, 'promptCaching' | 'cacheTtls'>;
  providerBrand: string;
  agentId: string;
  prefixHash: string;
}): CacheResult {
  const messages = input.messages.map((m) => ({ ...m }) as PromptMessage);
  const { promptCaching } = input.profile;
  if (promptCaching === 'automatic') {
    const providerOptions: ProviderOptions =
      input.providerBrand === 'openai'
        ? { openai: { promptCacheKey: `${input.agentId}:${input.prefixHash.slice(0, 16)}` } }
        : {};
    return { messages, providerOptions, breakpoints: 0 };
  }
  if (promptCaching !== 'explicit') return { messages, providerOptions: {}, breakpoints: 0 };

  const long = input.profile.cacheTtls.includes('1h');
  const marks: { index: number; ttl: '5m' | '1h' }[] = [];
  const { bp1, bp2, bp3 } = input.placement;
  if (bp1 >= 0) marks.push({ index: bp1, ttl: long ? '1h' : '5m' });
  if (bp2 >= 0) marks.push({ index: bp2, ttl: '5m' });
  if (bp3 >= 0) marks.push({ index: bp3, ttl: '5m' });
  marks.push({ index: messages.length - 1, ttl: '5m' });
  const unique = marks.filter(
    (m, i) => m.index >= 0 && marks.findIndex((o) => o.index === m.index) === i,
  );
  const placed = unique.slice(0, MAX_BREAKPOINTS);
  for (const mark of placed) {
    const target = messages[mark.index];
    if (!target) continue;
    messages[mark.index] = {
      ...target,
      providerOptions: {
        ...target.providerOptions,
        anthropic: { cacheControl: { type: 'ephemeral', ttl: mark.ttl } },
      },
    } as PromptMessage;
  }
  return { messages, providerOptions: {}, breakpoints: placed.length };
}
