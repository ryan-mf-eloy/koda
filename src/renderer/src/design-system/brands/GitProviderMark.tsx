import { HardDrive } from 'lucide-react';
import type { GitProvider } from '@/domain';
import { BrandIcon } from './BrandIcon';

export interface GitProviderMarkProps {
  provider: GitProvider;
  size?: number;
  /** Accessible name; decorative when omitted. */
  label?: string;
  className?: string;
}

/** Logo of a profile's service; a neutral drive for local-only profiles. */
export function GitProviderMark({ provider, size = 14, label, className }: GitProviderMarkProps) {
  if (provider !== 'local') {
    return <BrandIcon brand={provider} size={size} label={label ?? null} className={className} />;
  }
  return label ? (
    <HardDrive role="img" aria-label={label} strokeWidth={1.75} size={size} className={className} />
  ) : (
    <HardDrive aria-hidden strokeWidth={1.75} size={size} className={className} />
  );
}
