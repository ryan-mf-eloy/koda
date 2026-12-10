import { HardDrive } from 'lucide-react';
import type { GitProvider } from '@/domain';
import { BrandIcon } from '@/design-system/brands';

export interface ProviderMarkProps {
  provider: GitProvider;
  size?: number;
  className?: string;
}

/** Logo of a Git profile's service; a neutral drive for local-only profiles. Decorative. */
export function ProviderMark({ provider, size = 14, className }: ProviderMarkProps) {
  return provider === 'local' ? (
    <HardDrive aria-hidden strokeWidth={1.75} size={size} className={className} />
  ) : (
    <BrandIcon brand={provider} size={size} label={null} className={className} />
  );
}
