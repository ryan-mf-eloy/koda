import { cn } from '@/shared/lib/cn';
import { checkerboard } from '../checkerboard';
import { ImageArt } from '../viewer/ImageArt';

export interface ImageThumbProps {
  width: number;
  height: number;
  transparent: boolean;
  hue: number;
}

/** The image itself: cover-fitted, or a cut-out on a checkerboard when it has transparency. */
export function ImageThumb({ width, height, transparent, hue }: ImageThumbProps) {
  return (
    <div className={cn('absolute inset-0', transparent && checkerboard, transparent && 'p-[14%]')}>
      <ImageArt
        width={width}
        height={height}
        transparent={transparent}
        hue={hue}
        fit={transparent ? 'contain' : 'cover'}
      />
    </div>
  );
}
