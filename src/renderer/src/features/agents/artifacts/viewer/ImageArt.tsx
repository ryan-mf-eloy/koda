import type { SVGProps } from 'react';
import { hueColor } from '@/design-system/mascots';

export interface ImageArtProps extends Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> {
  width: number;
  height: number;
  transparent: boolean;
  hue: number;
  /** `cover` fills the box and crops (thumbnails); default draws at the given size. */
  fit?: 'cover' | 'contain';
  /** Drawn size; omit to fill the parent. */
  drawWidth?: number;
  drawHeight?: number;
}

/** The pixels of an image artifact (mock art): a landscape, or a cut-out sticker. */
export function ImageArt({
  width,
  height,
  transparent,
  hue,
  fit = 'contain',
  drawWidth,
  drawHeight,
  ...props
}: ImageArtProps) {
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio={fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet'}
      width={drawWidth ?? '100%'}
      height={drawHeight ?? '100%'}
      {...props}
    >
      {transparent ? (
        <g transform={`translate(${width / 2} ${height / 2})`}>
          <path
            d="M0-400c180 0 300 120 360 240s40 300-80 380-300 120-440 40-260-220-200-400S-180-400 0-400Z"
            fill={hueColor(hue, { l: 0.7, c: 0.16 })}
          />
          <ellipse cx="-110" cy="-20" rx="38" ry="70" fill={hueColor(hue, { l: 0.96, c: 0.02 })} />
          <ellipse cx="110" cy="-20" rx="38" ry="70" fill={hueColor(hue, { l: 0.96, c: 0.02 })} />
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
  );
}
