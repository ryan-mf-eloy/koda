import { attachmentArtifact } from './attachment-artifact';

const origin = { conversationId: 'launch', label: '#launch', at: '2026-12-10' };

describe('attachmentArtifact', () => {
  it('previews office files with their source', () => {
    const sheet = attachmentArtifact(
      { name: 'q4-roadmap.xlsx', sizeBytes: 371_000, mime: 'application/octet-stream' },
      origin,
      'm1-a2',
    );
    expect(sheet).toMatchObject({
      id: 'm1-a2',
      type: 'sheet',
      source: 'microsoft',
      extension: 'xlsx',
      origin: { kind: 'conversation', id: 'launch', label: '#launch' },
    });
  });

  it('maps pdf, markdown and documents', () => {
    const at = (name: string, mime = 'application/octet-stream') =>
      attachmentArtifact({ name, sizeBytes: 1, mime }, origin, name)?.type;
    expect(at('brief.pdf', 'application/pdf')).toBe('pdf');
    expect(at('review.md', 'text/markdown')).toBe('markdown');
    expect(at('notes.docx')).toBe('document');
    expect(at('deck.pptx')).toBe('slides');
  });

  it('leaves out what the viewer cannot show', () => {
    expect(
      attachmentArtifact({ name: 'logs.zip', sizeBytes: 1, mime: 'application/zip' }, origin, 'x'),
    ).toBeUndefined();
    expect(
      attachmentArtifact({ name: 'a.png', sizeBytes: 1, mime: 'image/png' }, origin, 'y'),
    ).toBeUndefined();
  });
});
