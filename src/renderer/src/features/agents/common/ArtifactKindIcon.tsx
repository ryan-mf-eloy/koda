import {
  FileCode2,
  FileText,
  Image,
  LayoutTemplate,
  Presentation,
  Sheet,
  type LucideIcon,
} from 'lucide-react';
import type { Artifact } from '@/domain';
import { cn } from '@/shared/lib/cn';

const icons: Record<Artifact['kind'], LucideIcon> = {
  document: FileText,
  page: LayoutTemplate,
  code: FileCode2,
  image: Image,
  sheet: Sheet,
  slides: Presentation,
};

export interface ArtifactKindIconProps {
  kind: Artifact['kind'];
  size?: 'sm' | 'md';
  className?: string;
}

/** Kind glyph in a quiet rounded well. */
export function ArtifactKindIcon({ kind, size = 'sm', className }: ArtifactKindIconProps) {
  const Icon = icons[kind];
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-md border border-line bg-inset text-fg-secondary',
        size === 'sm' ? 'size-7' : 'size-10 rounded-lg',
        className,
      )}
    >
      <Icon strokeWidth={1.75} className={size === 'sm' ? 'size-3.5' : 'size-5'} />
    </span>
  );
}
