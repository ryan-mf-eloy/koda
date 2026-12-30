import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';

/** Computer use (L23 §9): what other screens show of a session. It has no page of its own. */
export const computerFeature: FeatureManifest = {
  id: 'computer',
  locales: { en, 'pt-BR': ptBR },
};

export { FrameThumb } from './components/FrameThumb';
export { LiveView } from './components/LiveView';
export { PointerOnlyNotice } from './components/PointerOnlyNotice';
export { StopButton } from './components/StopButton';
export { TakeoverView } from './components/TakeoverView';
export { useAgentName } from './hooks/use-agent-name';
export { useLeaveScreen } from './hooks/use-leave-screen';
export type { PointerPress } from './lib/click-time';
export { useAnswerGate, type AnswerGate } from './hooks/use-answer-gate';
export {
  isStarting,
  useLiveSession,
  useLiveSessions,
  useScreenControl,
} from './hooks/use-live-sessions';
