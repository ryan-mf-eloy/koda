import TurndownService from 'turndown';

/**
 * HTML of a fetched page as Markdown or plain text for `web_fetch` (L08 §5.10). Turndown parses
 * with its bundled DOM-less parser (no scripts run, nothing is loaded); script, style and embedded
 * content are dropped before conversion. Page text is untrusted data: the envelope (L08 §5.5)
 * wraps it afterwards.
 */

const DROPPED = [
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'object',
  'embed',
  'svg',
  'canvas',
  'form',
  'head',
  'title',
] as const;

function converter(): TurndownService {
  const service = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
  });
  service.remove([...DROPPED]);
  return service;
}

let shared: TurndownService | undefined;

export function htmlToMarkdown(html: string): string {
  shared ??= converter();
  return shared.turndown(html).trim();
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

export function htmlToText(html: string): string {
  const withoutDropped = DROPPED.reduce(
    (text, tag) => text.replace(new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}\\s*>`, 'gi'), ' '),
    html.replace(/<!--[\s\S]*?-->/g, ' '),
  );
  const blocks = withoutDropped.replace(
    /<\/?(?:p|div|br|li|tr|h[1-6]|section|article|header|footer|pre|blockquote|table|ul|ol)\b[^>]*>/gi,
    '\n',
  );
  const text = decodeEntities(blocks.replace(/<[^>]*>/g, ''));
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v\u00a0]+/g, ' ').trim())
    .filter((line, i, lines) => line !== '' || (i > 0 && lines[i - 1] !== ''))
    .join('\n')
    .trim();
}

export function titleOf(html: string): string | undefined {
  const raw = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html)?.[1];
  const title = raw === undefined ? '' : decodeEntities(raw).replace(/\s+/g, ' ').trim();
  return title === '' ? undefined : title.slice(0, 500);
}
