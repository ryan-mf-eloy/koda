/** Named mascot sizes in pixels. */
export const mascotSizes = {
  xs: 16,
  sm: 20,
  md: 28,
  lg: 40,
  xl: 64,
  '2xl': 96,
  hero: 160,
} as const;

export type MascotSize = keyof typeof mascotSizes | number;

export function mascotPixels(size: MascotSize): number {
  return typeof size === 'number' ? size : mascotSizes[size];
}

/** Below this, mouths, sparkles, orbits and badges are dropped. */
export const DETAIL_MIN = 28;
/** From this size up, cheeks and eye glints appear. */
export const RICH_MIN = 40;
