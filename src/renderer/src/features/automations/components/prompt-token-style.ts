import type { PromptSegment } from '../lib/prompt-tokens';

/**
 * Colours of a token in the instructions. No padding or weight change: the field draws these
 * behind its own text, so a token must take exactly the width of the plain text.
 */
export const promptTokenClass: Record<Exclude<PromptSegment['kind'], 'text'>, string> = {
  agent: 'rounded-xs bg-info-soft text-info ring-2 ring-info-soft box-decoration-clone',
  skill: 'rounded-xs bg-ai-soft text-ai ring-2 ring-ai-soft box-decoration-clone',
  variable: 'rounded-xs bg-selected text-fg ring-2 ring-selected box-decoration-clone',
};
