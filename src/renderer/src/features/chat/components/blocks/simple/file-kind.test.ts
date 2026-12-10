import { fileKind, middleTruncate } from './file-kind';

describe('file helpers', () => {
  it('detects kinds from mime and extension', () => {
    expect(fileKind('application/pdf', 'a.pdf')).toBe('pdf');
    expect(fileKind('image/png', 'a.png')).toBe('image');
    expect(fileKind('text/csv', 'a.csv')).toBe('sheet');
    expect(fileKind('application/octet-stream', 'plans.ts')).toBe('code');
    expect(fileKind('application/x-unknown', 'blob')).toBe('other');
  });

  it('middle-truncates long names and keeps the extension', () => {
    expect(middleTruncate('short.pdf')).toBe('short.pdf');
    const out = middleTruncate('pricing-page-qa-checklist-final-v2.pdf', 24);
    expect(out).toHaveLength(24);
    expect(out.endsWith('-v2.pdf')).toBe(true);
    expect(out).toContain('…');
  });
});
