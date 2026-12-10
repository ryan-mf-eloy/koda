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

/** At or below this, the fur is drawn as a smooth body: strands would only add noise. */
export const SMOOTH_MAX = 24;
/** From this size up, the fine fur grain and mood ornaments (sparkles, z's, badge) appear. */
export const RICH_MIN = 56;
/** From this size up, the fur doubles its strands and thins them. */
export const DENSE_MIN = 80;

/** Eyes grow a little on small mascots so the face stays legible. */
export function eyeBoost(px: number): number {
  if (px <= 20) return 1.5;
  if (px <= 32) return 1.25;
  if (px <= 48) return 1.1;
  return 1;
}
