import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';

/** Computer use (L23 §9): what other screens show of a session. It has no page of its own. */
export const computerFeature: FeatureManifest = {
  id: 'computer',
  locales: { en, 'pt-BR': ptBR },
};

export { PointerOnlyNotice } from './components/PointerOnlyNotice';
export type { PointerPress } from './lib/click-time';
export { useAnswerGate, type AnswerGate } from './hooks/use-answer-gate';
export { useLiveSessions, useScreenControl } from './hooks/use-live-sessions';
