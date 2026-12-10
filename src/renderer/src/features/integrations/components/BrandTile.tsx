import { BrandIcon } from '@/design-system/brands';
import { cn } from '@/shared/lib/cn';

export interface BrandTileProps {
  brand: string;
  /** Tile size. */
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const sizes = {
  sm: { box: 'size-7 rounded-md', icon: 14 },
  md: { box: 'size-9 rounded-lg', icon: 18 },
  lg: { box: 'size-11 rounded-lg', icon: 22 },
} as const;

/** An integration's monochrome glyph in a soft square. */
export function BrandTile({ brand, size = 'md', className }: BrandTileProps) {
  const spec = sizes[size];
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center border border-line bg-raised text-fg',
        spec.box,
        className,
      )}
    >
      <BrandIcon brand={brand} size={spec.icon} label={null} />
    </span>
  );
}
