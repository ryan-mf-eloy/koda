import { BrandIcon } from '@/design-system/brands';
import { cn } from '@/shared/lib/cn';

export interface BrandTileProps {
  /** Integration key or MCP server id (`mcp-…`). */
  brand: string;
  /** sm 28 · md 36 · lg 44 · xl 56. */
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const sizes = {
  sm: { box: 'size-7 rounded-md', icon: 16 },
  md: { box: 'size-9 rounded-lg', icon: 20 },
  lg: { box: 'size-11 rounded-xl', icon: 24 },
  xl: { box: 'size-14 rounded-2xl', icon: 32 },
} as const;

/**
 * The integration's colour logo on a light tile. The tile is scoped to the light theme so it is
 * white with dark ink in both themes: vendor colours and monochrome marks (GitHub, Notion) read
 * the same everywhere, the way app icons do.
 */
export function BrandTile({ brand, size = 'md', className }: BrandTileProps) {
  const spec = sizes[size];
  return (
    <span
      data-theme="light"
      className={cn(
        'flex shrink-0 items-center justify-center bg-raised text-fg shadow-sm ring-1 ring-line',
        spec.box,
        className,
      )}
    >
      <BrandIcon brand={brand} size={spec.icon} label={null} color />
    </span>
  );
}
