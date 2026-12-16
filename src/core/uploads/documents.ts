import { FILE_BYTES, MAX_DOC_CHARS } from './media-schema.ts';

export async function pdfDocument(bytes: Uint8Array) {
  const { getDocumentProxy } = await import('unpdf');
  return getDocumentProxy(bytes, { useSystemFonts: false, disableFontFace: true, verbosity: 0 });
}

export async function pdfText(bytes: Uint8Array, pages?: number[]) {
  const { extractText } = await import('unpdf');
  const doc = await pdfDocument(bytes);
  try {
    const { text } = await extractText(doc, pages ? { pages } : {});
    return text.join('\n\f\n').slice(0, MAX_DOC_CHARS);
  } finally {
    await doc.loadingTask.destroy();
  }
}

export async function markdown(bytes: Uint8Array, html: boolean) {
  if (html) {
    const { default: Turndown } = await import('turndown');
    const converter = new Turndown({ headingStyle: 'atx' });
    converter.remove(['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript']);
    return converter.turndown(new TextDecoder().decode(bytes)).slice(0, MAX_DOC_CHARS);
  }
  const { parseOffice } = await import('officeparser');
  const ast = await parseOffice(Buffer.from(bytes), {
    extractAttachments: false,
    ocr: false,
    decompressionLimits: {
      maxUncompressedBytes: FILE_BYTES,
      maxZipEntries: 2000,
      maxTableCells: 500000,
      maxXmlElements: 500000,
      maxRepeatedContent: MAX_DOC_CHARS,
    },
  });
  return (await ast.to('md')).value.slice(0, MAX_DOC_CHARS);
}
