export type FileKind =
  'pdf' | 'image' | 'audio' | 'video' | 'archive' | 'sheet' | 'code' | 'doc' | 'other';

/** Coarse file kind from a MIME type and name, for the icon and label. */
export function fileKind(mime: string, name: string): FileKind {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  if (/zip|tar|gzip|compressed/.test(mime)) return 'archive';
  if (/spreadsheet|csv|excel/.test(mime) || ['csv', 'xlsx'].includes(ext)) return 'sheet';
  if (['ts', 'tsx', 'js', 'json', 'py', 'go', 'rs', 'sh'].includes(ext)) return 'code';
  if (/word|document|text/.test(mime)) return 'doc';
  return 'other';
}

/** Shortens long names in the middle, keeping the extension: "pricing-pa…-v2.pdf". */
export function middleTruncate(name: string, max = 32): string {
  if (name.length <= max) return name;
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 && name.length - dot <= 6 ? name.slice(dot) : '';
  const base = ext ? name.slice(0, dot) : name;
  const keep = max - ext.length - 1;
  const head = Math.ceil(keep * 0.6);
  const tail = keep - head;
  return `${base.slice(0, head)}…${base.slice(base.length - tail)}${ext}`;
}
