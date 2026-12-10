import {
  ChartColumn,
  FileCode2,
  FileText,
  FileType2,
  Globe,
  Image,
  Presentation,
  Sheet,
  type LucideIcon,
} from 'lucide-react';
import type { Artifact, ArtifactType } from '@/domain';
import { BrandIcon } from '@/design-system/brands';
import { cn } from '@/shared/lib/cn';

export const artifactTypeIcons: Record<ArtifactType, LucideIcon> = {
  document: FileText,
  pdf: FileType2,
  markdown: FileText,
  sheet: Sheet,
  slides: Presentation,
  image: Image,
  chart: ChartColumn,
  code: FileCode2,
  page: Globe,
};

export interface ArtifactTypeIconProps {
  artifact: Pick<Artifact, 'type' | 'source'>;
  size?: number;
  className?: string;
}

/**
 * The file's format mark: Google Workspace files show the Drive logo (the only Google Workspace
 * logo bundled); everything else a neutral glyph for its type.
 */
export function ArtifactTypeIcon({ artifact, size = 14, className }: ArtifactTypeIconProps) {
  if (artifact.source === 'google') {
    return <BrandIcon brand="google-drive" size={size} label={null} className={className} />;
  }
  const Icon = artifactTypeIcons[artifact.type];
  return (
    <Icon
      strokeWidth={1.75}
      aria-hidden
      className={cn('shrink-0', className)}
      style={{ width: size, height: size }}
    />
  );
}
