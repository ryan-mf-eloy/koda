import type { ProviderBrand } from '@/domain';
import { Glyph } from './Glyph';
import { providerGlyphs } from './glyphs';
import { brandLabel } from './labels';
import { Monogram } from './Monogram';

export interface ProviderIconProps {
  brand: ProviderBrand;
  /** Pixels. Default 16. */
  size?: number;
  /** Accessible name; defaults to the brand's name. `null` makes it decorative. */
  label?: string | null;
  className?: string;
}

/** Monochrome glyph for an AI model provider. Inherits text color. */
export function ProviderIcon({ brand, size = 16, label, className }: ProviderIconProps) {
  const name = label === null ? undefined : (label ?? brandLabel(brand));
  return (
    <Glyph size={size} label={name} className={className}>
      {providerGlyphs[brand] ?? <Monogram text={brandLabel(brand)} />}
    </Glyph>
  );
}
