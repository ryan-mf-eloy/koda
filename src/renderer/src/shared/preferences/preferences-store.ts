import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Locale, Preferences, ThemePreference } from '@/domain';
import { startupParam } from '@/shared/lib/platform';

export type ChatWidth = 'narrow' | 'comfortable' | 'wide';

/**
 * Domain preferences plus two presentation values owned by the shell:
 * the interface font size (root scale) and the chat column width.
 */
export interface AppPreferences extends Preferences {
  /** Interface font size in px, 12–15. 13 is the design baseline. */
  fontSize: number;
  chatWidth: ChatWidth;
}

export const fontSizeRange = { min: 12, max: 15, base: 13 } as const;

const defaults: AppPreferences = {
  theme: 'dark',
  density: 'comfortable',
  locale: 'en',
  reduceMotion: false,
  animateMascots: true,
  usageDisplay: 'used',
  statusBarDetail: 'detailed',
  sendWith: 'enter',
  notifications: { needsYou: true, finished: true, failed: true, mentions: true, sounds: false },
  telemetry: false,
  fontSize: fontSizeRange.base,
  chatWidth: 'comfortable',
};

interface PreferencesState extends AppPreferences {
  set: (patch: Partial<AppPreferences>) => void;
  reset: () => void;
}

function startupOverrides(): Partial<AppPreferences> {
  const overrides: Partial<AppPreferences> = {};
  const theme = startupParam('theme');
  if (theme === 'dark' || theme === 'light' || theme === 'system') overrides.theme = theme;
  const lang = startupParam('lang');
  if (lang === 'en' || lang === 'pt-BR') overrides.locale = lang;
  return overrides;
}

/** User preferences that drive presentation. Persisted locally. */
export const usePreferences = create<PreferencesState>()(
  persist(
    (set) => ({
      ...defaults,
      set: (patch) => set(patch),
      reset: () => set(defaults),
    }),
    {
      name: 'koda.preferences',
      merge: (persisted, current) => ({
        ...current,
        ...(persisted as Partial<AppPreferences>),
        ...startupOverrides(),
      }),
    },
  ),
);

export function resolveTheme(theme: ThemePreference): 'dark' | 'light' {
  if (theme !== 'system') return theme;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export type { Locale };
