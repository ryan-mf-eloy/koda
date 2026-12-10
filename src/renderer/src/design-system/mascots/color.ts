/** Colors derived from a single OKLCH hue. Tuned to read on both the dark and light themes. */
export interface MascotPalette {
  /** Top-left stop of the body gradient. */
  bodyLight: string;
  /** Bottom-right stop of the body gradient. */
  bodyDark: string;
  /** Soft glow and specular glint. */
  highlight: string;
  /** Inner shadow at the bottom of the body and rim line. */
  shade: string;
  /** Eyes, mouth and brows. */
  eye: string;
  /** Accent strokes around the mascot (working ring, sparkles). */
  ring: string;
  /** Translucent tint for backgrounds behind a mascot. */
  soft: string;
}

const clampHue = (hue: number) => (((Math.round(hue * 10) / 10) % 360) + 360) % 360;
const fmt = (n: number) => Number(n.toFixed(3));

/** `oklch(l c h)` for a hue; defaults suit chips, dots and chart marks on both themes. */
export function hueColor(
  hue: number,
  { l = 0.72, c = 0.14, alpha }: { l?: number; c?: number; alpha?: number } = {},
): string {
  const base = `oklch(${fmt(l)} ${fmt(c)} ${clampHue(hue)}`;
  return alpha === undefined ? `${base})` : `${base} / ${fmt(alpha)})`;
}

/** Translucent tint of a hue for tag backgrounds and selected states. */
export function hueSoft(hue: number): string {
  return hueColor(hue, { l: 0.7, c: 0.14, alpha: 0.16 });
}

/**
 * Yellow-green hues look muddy when darkened, so they get a touch more lightness and the
 * cool hues a touch more chroma. Returns [lightness offset, chroma multiplier].
 */
function hueCorrection(hue: number): [number, number] {
  const h = clampHue(hue);
  if (h >= 70 && h <= 115) return [0.09, 1.05];
  if (h > 115 && h <= 135) return [0.05, 1];
  if (h >= 200 && h <= 290) return [-0.01, 1.08];
  return [0, 1];
}

/** Every color a mascot body needs, from its hue. */
export function mascotPalette(hue: number): MascotPalette {
  const [dl, kc] = hueCorrection(hue);
  // Darkened yellows drift toward olive; warm their shadow side a little instead.
  const h = clampHue(hue);
  const warm = h >= 70 && h <= 115 ? -14 : 0;
  return {
    bodyLight: hueColor(hue, { l: 0.86 + dl / 2, c: 0.1 * kc }),
    bodyDark: hueColor(hue + warm, { l: 0.66 + dl, c: 0.15 * kc }),
    highlight: hueColor(hue, { l: 0.98, c: 0.02 }),
    shade: hueColor(hue + warm, { l: 0.42 + dl, c: 0.12 * kc }),
    eye: hueColor(hue, { l: 0.23, c: 0.04 }),
    ring: hueColor(hue, { l: 0.72 + dl / 2, c: 0.15 * kc }),
    soft: hueColor(hue, { l: 0.72, c: 0.13 * kc, alpha: 0.16 }),
  };
}
