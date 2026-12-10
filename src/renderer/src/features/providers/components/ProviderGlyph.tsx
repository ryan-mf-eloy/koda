import { Cpu } from 'lucide-react';
import type { Provider } from '@/domain';
import { ProviderIcon } from '@/design-system/brands';
import { cn } from '@/shared/lib/cn';
import { useProviders } from '../store';

export interface ProviderGlyphProps {
  provider: Pick<Provider, 'id' | 'brand' | 'auth' | 'name'>;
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
 * The provider's colour logo on a light tile, scoped to the light theme so it reads the same in
 * both themes. Hand-added local servers get a chip, other custom endpoints a server icon.
 */
export function ProviderGlyph({ provider, size = 'md', className }: ProviderGlyphProps) {
  const customLocal = useProviders(
    (state) => state.customIds.includes(provider.id) && provider.auth === 'local',
  );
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
      {customLocal ? (
        <Cpu strokeWidth={1.75} style={{ width: spec.icon, height: spec.icon }} aria-hidden />
      ) : (
        <ProviderIcon brand={provider.brand} size={spec.icon} label={null} color />
      )}
    </span>
  );
}
