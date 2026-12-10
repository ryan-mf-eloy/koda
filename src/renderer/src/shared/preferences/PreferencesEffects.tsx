import { useEffect } from 'react';
import { i18n } from '@/shared/i18n';
import { platform } from '@/shared/lib/platform';
import { resolveTheme, usePreferences } from './preferences-store';

/** Mirrors preferences onto <html> so tokens and variants react to them. Renders nothing. */
export function PreferencesEffects(): null {
  const theme = usePreferences((state) => state.theme);
  const density = usePreferences((state) => state.density);
  const locale = usePreferences((state) => state.locale);
  const reduceMotion = usePreferences((state) => state.reduceMotion);

  useEffect(() => {
    const root = document.documentElement;
    const apply = () => (root.dataset['theme'] = resolveTheme(theme));
    apply();
    if (theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: light)');
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset['density'] = density;
    root.dataset['platform'] = platform;
    root.dataset['motion'] = reduceMotion ? 'reduced' : 'full';
  }, [density, reduceMotion]);

  useEffect(() => {
    document.documentElement.lang = locale;
    void i18n.changeLanguage(locale);
  }, [locale]);

  return null;
}
