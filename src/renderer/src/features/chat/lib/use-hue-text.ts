import { hueColor } from '@/design-system/mascots';
import { resolveTheme, usePreferences } from '@/shared/preferences';

/** An agent's hue as a text color that stays readable on the current theme. */
export function useHueText(hue: number | undefined): string | undefined {
  const theme = usePreferences((state) => state.theme);
  if (hue === undefined) return undefined;
  const light = resolveTheme(theme) === 'light';
  return hueColor(hue, light ? { l: 0.5, c: 0.15 } : { l: 0.78, c: 0.13 });
}
