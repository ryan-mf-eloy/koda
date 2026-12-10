import type { ProviderBrand } from '@/domain';
import {
  integrationMarks,
  modelMarks,
  providerChartHex,
  providerMarks,
  type BrandMark,
} from './marks';
import type { IntegrationBrand, ModelFamily } from './labels';

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

/**
 * Whether a brand hex reads on both the dark and the light canvas. Near-black and near-white
 * brand colours (GitHub, Notion, Vercel…) are monochrome marks: they keep `currentColor`.
 */
export function isChromatic(hex: string | undefined): hex is string {
  if (!hex) return false;
  const l = luminance(hex);
  return l > 0.04 && l < 0.75;
}

export function markOf(brand: string): BrandMark | undefined {
  return (
    providerMarks[brand as ProviderBrand] ??
    modelMarks[brand as ModelFamily] ??
    integrationMarks[brand as IntegrationBrand]
  );
}

/**
 * Brand colour (hex) for chart series, legends and large catalog tiles. Accepts a provider,
 * model family or integration key. Returns `undefined` for monochrome brands (OpenAI, xAI,
 * Ollama, GitHub…) and unknown keys: use the chart palette for those.
 */
export function brandColor(brand: ProviderBrand | ModelFamily | IntegrationBrand | (string & {})) {
  const chart = providerChartHex[brand as ProviderBrand];
  if (chart) return chart;
  const mark = markOf(brand);
  const value = mark?.kind === 'logo' ? mark.hex : undefined;
  return isChromatic(value) ? value : undefined;
}
