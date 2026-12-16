/** Deterministic, offline media for worker and ownership tests. */
export function pcm(seconds = 1) {
  const rate = 8000;
  const samples = seconds * rate;
  const data = Buffer.alloc(44 + samples * 2);
  data.write('RIFF');
  data.writeUInt32LE(data.length - 8, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(samples * 2, 40);
  data.writeInt16LE(-16384, 44);
  data.writeInt16LE(8192, data.length - 2);
  return data;
}

export function pdf(pageCount: number) {
  let body = '%PDF-1.4\n';
  const table = ['0000000000 65535 f '];
  function object(text: string) {
    const offset = String(body.length).padStart(10, '0');
    body += `${table.length} 0 obj\n${text}\nendobj\n`;
    table.push(`${offset} 00000 n `);
  }
  object('<< /Type /Catalog /Pages 2 0 R >>');
  const kids = Array.from({ length: pageCount }, (_, i) => `${4 + 2 * i} 0 R`).join(' ');
  object(`<< /Type /Pages /Count ${pageCount} /Kids [${kids}] >>`);
  object('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (let page = 1; page <= pageCount; page++) {
    object(
      `<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 3 0 R >> >> /MediaBox [0 0 600 800] /Contents ${5 + 2 * (page - 1)} 0 R >>`,
    );
    const content = `BT /F1 12 Tf 10 790 Td (Example page ${page}) Tj ET\n`;
    object(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
  }
  const xref = body.length;
  return Buffer.from(
    body +
      `xref\n0 ${table.length}\n${table.join('\n')}\ntrailer << /Size ${table.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  );
}

/** Minimal EBML segment with an Opus track and optional VP8 track, one second long. */
export function webm(video = false) {
  const elem = (id: string, ...content: Buffer[]) => {
    const bytes = Buffer.concat(content);
    if (bytes.length > 126) throw new Error('short EBML lengths only');
    return Buffer.concat([Buffer.from(id, 'hex'), Buffer.from([128 + bytes.length]), bytes]);
  };
  const duration = Buffer.alloc(8);
  duration.writeDoubleBE(1000);
  const info = elem('1549a966', elem('4489', duration));
  const track = (kind: number, codec: string) =>
    elem(
      'ae',
      elem('d7', Buffer.from([kind])),
      elem('73c5', Buffer.from([kind])),
      elem('83', Buffer.from([kind])),
      elem('86', Buffer.from(codec)),
    );
  const tracks = elem('1654ae6b', track(2, 'A_OPUS'), ...(video ? [track(1, 'V_VP8')] : []));
  return Buffer.concat([
    elem('1a45dfa3', elem('4282', Buffer.from('webm'))),
    elem('18538067', info, tracks),
  ]);
}
