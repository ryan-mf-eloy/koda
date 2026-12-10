import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Locale, Preferences, ThemePreference } from '@/domain';
import { startupParam } from '@/shared/lib/platform';

const defaults: Preferences = {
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
};

interface PreferencesState extends Preferences {
  set: (patch: Partial<Preferences>) => void;
  reset: () => void;
}

function startupOverrides(): Partial<Preferences> {
  const overrides: Partial<Preferences> = {};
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
        ...(persisted as Partial<Preferences>),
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
