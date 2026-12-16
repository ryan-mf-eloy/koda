// Synthetic pages can independently omit the text layer, including all pages of a scan.
export function pdf(count: number, blank = 0) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' +
      count +
      ' /Kids [' +
      Array.from({ length: count }, (_, i) => 4 + i + ' 0 R').join(' ') +
      '] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  for (let p = 0; p < count; p++)
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 210 270] /Resources << /Font << /F1 3 0 R >> >> /Contents ' +
        (4 + count + p) +
        ' 0 R >>',
    );
  for (let p = 0; p < count; p++) {
    const stream =
      p < blank ? '0 0 10 10 re f' : 'BT /F1 12 Tf 20 120 Td (Postal page ' + (p + 1) + ') Tj ET';
    objects.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
  }
  let data = '%PDF-1.4\n',
    xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (const [i, s] of objects.entries()) {
    xref += String(data.length).padStart(10, '0') + ' 00000 n \n';
    data += i + 1 + ' 0 obj\n' + s + '\nendobj\n';
  }
  return Buffer.from(
    data +
      xref +
      'trailer\n<< /Size ' +
      (objects.length + 1) +
      ' /Root 1 0 R >>\nstartxref\n' +
      data.length +
      '\n%%EOF\n',
  );
}
export function pcm(seconds: number) {
  const n = seconds * 32000,
    buf = Buffer.alloc(n + 44);
  buf.write('RIFF');
  buf.writeUInt32LE(n + 36, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n, 40);
  return buf;
}
