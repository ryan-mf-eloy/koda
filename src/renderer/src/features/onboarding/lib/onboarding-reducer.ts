export const STEPS = ['welcome', 'connect', 'team', 'style', 'ready'] as const;
export type StepId = (typeof STEPS)[number];
export const LAST_STEP = STEPS.length - 1;

export const PROVIDER_CHOICES = [
  'anthropic',
  'openai',
  'google',
  'xai',
  'ollama',
  'other',
] as const;
export type ProviderChoice = (typeof PROVIDER_CHOICES)[number];

export type KeyStatus = 'idle' | 'testing' | 'ok' | 'invalid';

/** Starter teammates preselected on the team step. */
export const DEFAULT_TEAM = ['lead', 'builder', 'reviewer'];

export interface OnboardingState {
  step: number;
  /** 1 when moving forward, -1 when going back; drives the slide direction. */
  direction: 1 | -1;
  provider: ProviderChoice | null;
  key: string;
  keyStatus: KeyStatus;
  /** Ids of the starter teammates picked so far. */
  team: string[];
}

export type OnboardingAction =
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'goto'; step: number }
  | { type: 'selectProvider'; provider: ProviderChoice }
  | { type: 'setKey'; key: string }
  | { type: 'testStart' }
  | { type: 'testDone' }
  | { type: 'toggleTeammate'; id: string };

export const initialOnboarding: OnboardingState = {
  step: 0,
  direction: 1,
  provider: null,
  key: '',
  keyStatus: 'idle',
  team: DEFAULT_TEAM,
};

/** Local providers need no key; everyone else needs something key-shaped. */
export function isKeyValid(provider: ProviderChoice | null, key: string): boolean {
  if (provider === 'ollama') return true;
  return /^\S{8,}$/.test(key.trim());
}

const clampStep = (step: number) => Math.min(LAST_STEP, Math.max(0, step));

export function onboardingReducer(
  state: OnboardingState,
  action: OnboardingAction,
): OnboardingState {
  switch (action.type) {
    case 'next':
      return state.step === LAST_STEP ? state : { ...state, step: state.step + 1, direction: 1 };
    case 'back':
      return state.step === 0 ? state : { ...state, step: state.step - 1, direction: -1 };
    case 'goto': {
      const step = clampStep(action.step);
      if (step === state.step) return state;
      return { ...state, step, direction: step > state.step ? 1 : -1 };
    }
    case 'selectProvider':
      if (state.provider === action.provider) return state;
      return { ...state, provider: action.provider, key: '', keyStatus: 'idle' };
    case 'setKey':
      return { ...state, key: action.key, keyStatus: 'idle' };
    case 'testStart':
      return state.provider ? { ...state, keyStatus: 'testing' } : state;
    case 'testDone':
      if (state.keyStatus !== 'testing') return state;
      return { ...state, keyStatus: isKeyValid(state.provider, state.key) ? 'ok' : 'invalid' };
    case 'toggleTeammate': {
      const has = state.team.includes(action.id);
      return {
        ...state,
        team: has ? state.team.filter((id) => id !== action.id) : [...state.team, action.id],
      };
    }
  }
}
