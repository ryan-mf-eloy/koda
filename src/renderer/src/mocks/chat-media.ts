/**
 * Placeholder imagery for chat mocks: Open Graph images, video posters, card covers and favicons,
 * drawn as inline SVG data URIs (the CSP allows `data:` images; nothing is loaded from the network).
 * Colours are OKLCH so they sit well in both themes.
 */

function svg(body: string, width: number, height: number): string {
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(doc)}`;
}

/** A two-stop palette by hue angle: deep at one corner, lighter at the other. */
function palette(hue: number) {
  return {
    deep: `oklch(0.32 0.09 ${hue})`,
    mid: `oklch(0.55 0.14 ${hue})`,
    light: `oklch(0.82 0.09 ${hue})`,
    glow: `oklch(0.92 0.05 ${(hue + 40) % 360})`,
  };
}

const font = `font-family="Inter, system-ui, sans-serif"`;

function escape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

type Pattern = 'orbs' | 'bars' | 'waves' | 'grid' | 'stack';

function decoration(pattern: Pattern, w: number, h: number, hue: number): string {
  const p = palette(hue);
  switch (pattern) {
    case 'orbs':
      return `<circle cx="${w * 0.78}" cy="${h * 0.3}" r="${h * 0.32}" fill="${p.light}" opacity="0.55"/><circle cx="${w * 0.64}" cy="${h * 0.62}" r="${h * 0.2}" fill="${p.glow}" opacity="0.35"/>`;
    case 'bars':
      return Array.from({ length: 7 }, (_, i) => {
        const bh = h * (0.18 + ((i * 37) % 50) / 100);
        return `<rect x="${w * 0.52 + i * w * 0.062}" y="${h * 0.82 - bh}" width="${w * 0.042}" height="${bh}" rx="${w * 0.01}" fill="${i === 6 ? p.glow : p.light}" opacity="${0.45 + i * 0.07}"/>`;
      }).join('');
    case 'waves':
      return [0, 1, 2]
        .map(
          (i) =>
            `<path d="M0 ${h * (0.62 + i * 0.1)} C ${w * 0.25} ${h * (0.5 + i * 0.1)}, ${w * 0.5} ${h * (0.78 + i * 0.08)}, ${w} ${h * (0.58 + i * 0.1)} L ${w} ${h} L 0 ${h} Z" fill="${i === 0 ? p.light : p.mid}" opacity="${0.35 + i * 0.15}"/>`,
        )
        .join('');
    case 'grid':
      return Array.from({ length: 12 }, (_, i) => {
        const col = i % 4;
        const row = Math.floor(i / 4);
        return `<rect x="${w * 0.5 + col * w * 0.11}" y="${h * 0.16 + row * h * 0.22}" width="${w * 0.09}" height="${h * 0.17}" rx="${w * 0.012}" fill="${(i * 5) % 3 === 0 ? p.glow : p.light}" opacity="${0.3 + ((i * 7) % 5) / 10}"/>`;
      }).join('');
    case 'stack':
      return [0, 1, 2]
        .map(
          (i) =>
            `<rect x="${w * (0.56 + i * 0.05)}" y="${h * (0.2 + i * 0.12)}" width="${w * 0.32}" height="${h * 0.46}" rx="${w * 0.02}" fill="${i === 2 ? 'white' : p.light}" opacity="${0.4 + i * 0.25}"/>`,
        )
        .join('');
  }
}

export interface ArtOptions {
  hue: number;
  pattern: Pattern;
  /** Big text on the image. */
  title?: string;
  /** Small text above the title. */
  kicker?: string;
}

function art(w: number, h: number, { hue, pattern, title, kicker }: ArtOptions): string {
  const p = palette(hue);
  const titleSize = Math.round(h * 0.085);
  const lines = title ? wrap(title, Math.round(w / (titleSize * 0.62) / 2)) : [];
  const text = [
    kicker
      ? `<text x="${w * 0.06}" y="${h * 0.2}" ${font} font-size="${Math.round(h * 0.04)}" font-weight="600" fill="white" opacity="0.75" letter-spacing="1">${escape(kicker.toUpperCase())}</text>`
      : '',
    ...lines.map(
      (line, i) =>
        `<text x="${w * 0.06}" y="${h * 0.34 + i * titleSize * 1.2}" ${font} font-size="${titleSize}" font-weight="700" fill="white">${escape(line)}</text>`,
    ),
  ].join('');
  return svg(
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.deep}"/><stop offset="1" stop-color="${p.mid}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>${decoration(pattern, w, h, hue)}${text}`,
    w,
    h,
  );
}

function wrap(text: string, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && (line + ' ' + word).length > max) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

/** 1200×630, the Open Graph image size. */
export const ogImage = (options: ArtOptions) => art(1200, 630, options);

/** 1280×720 video poster. */
export const videoPoster = (options: ArtOptions) => art(1280, 720, options);

/** 640×400 card cover. */
export const cardCover = (options: ArtOptions) => art(640, 400, options);

/** A 32px rounded favicon with a letter. */
export function favicon(letter: string, hue: number): string {
  const p = palette(hue);
  return svg(
    `<rect width="32" height="32" rx="8" fill="${p.mid}"/><text x="16" y="22" text-anchor="middle" ${font} font-size="17" font-weight="700" fill="white">${escape(letter)}</text>`,
    32,
    32,
  );
}
