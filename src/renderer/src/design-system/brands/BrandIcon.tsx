import { Glyph } from './Glyph';
import { brandGlyphs } from './glyphs';
import { brandLabel, type IntegrationBrand } from './labels';
import { Monogram } from './Monogram';

export interface BrandIconProps {
  /** Integration key (e.g. `github`). Unknown keys render a monogram. */
  brand: IntegrationBrand | (string & {});
  /** Pixels. Default 16. */
  size?: number;
  /** Accessible name; defaults to the brand's name. `null` makes it decorative. */
  label?: string | null;
  className?: string;
}

/** Monochrome glyph for an integration. Inherits text color. */
export function BrandIcon({ brand, size = 16, label, className }: BrandIconProps) {
  const name = label === null ? undefined : (label ?? brandLabel(brand));
  const glyph = brandGlyphs[brand as IntegrationBrand];
  return (
    <Glyph size={size} label={name} className={className}>
      {glyph ?? <Monogram text={brandLabel(brand)} />}
    </Glyph>
  );
}
