import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useElementSize } from '@/design-system/charts';
import { hueColor } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';
import { checkerboard } from '../checkerboard';
import { ViewerBar } from './ViewerBar';
import { fitZoom } from './zoom';
import { ZoomControls } from './ZoomControls';

export interface ImageViewProps {
  width: number;
  height: number;
  transparent: boolean;
  hue: number;
  name: string;
}

/** An image at fit or any zoom, on a checkerboard when it has transparency, with its size. */
export function ImageView({ width, height, transparent, hue, name }: ImageViewProps) {
  const { t } = useTranslation('agents');
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [stage, size] = useElementSize<HTMLDivElement>();
  const fit = Math.min(fitZoom(size.width, width, 64, 2), fitZoom(size.height, height, 64, 2));
  const scale = zoom === 'fit' ? fit : zoom;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ViewerBar>
        <span className="text-xs text-fg-muted tabular">
          {t('viewer.dimensions', { width, height })}
          {transparent ? ` · ${t('viewer.transparent')}` : ''}
        </span>
        <ZoomControls
          zoom={scale}
          onZoomChange={setZoom}
          onFit={() => setZoom('fit')}
          fitted={zoom === 'fit'}
        />
      </ViewerBar>
      <div
        ref={stage}
        className={cn('min-h-0 flex-1 overflow-auto', transparent ? checkerboard : 'bg-inset')}
      >
        <div className="flex min-h-full min-w-max items-center justify-center p-8">
          <svg
            role="img"
            aria-label={name}
            viewBox={`0 0 ${width} ${height}`}
            width={width * scale}
            height={height * scale}
            className={transparent ? undefined : 'rounded-sm shadow-md'}
          >
            {transparent ? (
              <g transform={`translate(${width / 2} ${height / 2})`}>
                <path
                  d="M0-400c180 0 300 120 360 240s40 300-80 380-300 120-440 40-260-220-200-400S-180-400 0-400Z"
                  fill={hueColor(hue, { l: 0.7, c: 0.16 })}
                />
                <ellipse
                  cx="-110"
                  cy="-20"
                  rx="38"
                  ry="70"
                  fill={hueColor(hue, { l: 0.96, c: 0.02 })}
                />
                <ellipse
                  cx="110"
                  cy="-20"
                  rx="38"
                  ry="70"
                  fill={hueColor(hue, { l: 0.96, c: 0.02 })}
                />
              </g>
            ) : (
              <>
                <rect width={width} height={height} fill={hueColor(hue, { l: 0.84, c: 0.08 })} />
                <circle
                  cx={width * 0.78}
                  cy={height * 0.32}
                  r={height * 0.16}
                  fill={hueColor(hue + 30, { l: 0.92, c: 0.12 })}
                />
                <path
                  d={`M0 ${height * 0.78} L${width * 0.3} ${height * 0.42} L${width * 0.5} ${height * 0.64} L${width * 0.64} ${height * 0.5} L${width} ${height * 0.86} V${height} H0Z`}
                  fill={hueColor(hue, { l: 0.6, c: 0.14 })}
                />
                <path
                  d={`M0 ${height * 0.9} L${width * 0.22} ${height * 0.72} L${width * 0.48} ${height * 0.9} L${width * 0.7} ${height * 0.76} L${width} ${height * 0.92} V${height} H0Z`}
                  fill={hueColor(hue, { l: 0.46, c: 0.12 })}
                />
              </>
            )}
          </svg>
        </div>
      </div>
    </div>
  );
}
