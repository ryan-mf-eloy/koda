import type { Artifact } from '@/domain';
import { hashSeed } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';
import { ChartThumb } from './thumbs/ChartThumb';
import { CodeThumb } from './thumbs/CodeThumb';
import { ImageThumb } from './thumbs/ImageThumb';
import { PageThumb } from './thumbs/PageThumb';
import { PaperThumb } from './thumbs/PaperThumb';
import { SheetThumb } from './thumbs/SheetThumb';
import { SlidesThumb } from './thumbs/SlidesThumb';

export interface ArtifactThumbnailProps {
  artifact: Pick<Artifact, 'id' | 'type' | 'transparent'>;
  className?: string;
}

/** A miniature that looks like the content (sheet grid, page of text, picture, slide…). */
export function ArtifactThumbnail({ artifact, className }: ArtifactThumbnailProps) {
  const hue = hashSeed(artifact.id) % 360;
  let body;
  switch (artifact.type) {
    case 'sheet':
      body = <SheetThumb />;
      break;
    case 'slides':
      body = <SlidesThumb />;
      break;
    case 'code':
      body = <CodeThumb />;
      break;
    case 'page':
      body = <PageThumb />;
      break;
    case 'chart':
      body = <ChartThumb />;
      break;
    case 'image':
      body = <ImageThumb hue={hue} transparent={artifact.transparent} />;
      break;
    default:
      body = <PaperThumb type={artifact.type} />;
  }
  return (
    <div
      aria-hidden
      className={cn('relative overflow-hidden rounded-lg border border-line bg-inset', className)}
    >
      {body}
    </div>
  );
}
