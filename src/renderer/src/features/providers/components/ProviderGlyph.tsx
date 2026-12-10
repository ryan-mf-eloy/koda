import { Cpu } from 'lucide-react';
import type { Provider } from '@/domain';
import { ProviderIcon } from '@/design-system/brands';
import { cn } from '@/shared/lib/cn';
import { useProviders } from '../store';

export interface ProviderGlyphProps {
  provider: Pick<Provider, 'id' | 'brand' | 'auth' | 'name'>;
  /** Tile size. */
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const sizes = {
  sm: { box: 'size-6 rounded-sm', icon: 13 },
  md: { box: 'size-8 rounded-md', icon: 16 },
  lg: { box: 'size-11 rounded-lg', icon: 22 },
} as const;

/** Provider glyph in a soft square; hand-added local servers get a chip, other endpoints a plug. */
export function ProviderGlyph({ provider, size = 'md', className }: ProviderGlyphProps) {
  const customLocal = useProviders(
    (state) => state.customIds.includes(provider.id) && provider.auth === 'local',
  );
  const spec = sizes[size];
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center border border-line bg-raised text-fg',
        spec.box,
        className,
      )}
    >
      {customLocal ? (
        <Cpu strokeWidth={1.75} style={{ width: spec.icon, height: spec.icon }} aria-hidden />
      ) : (
        <ProviderIcon brand={provider.brand} size={spec.icon} label={null} />
      )}
    </span>
  );
}
