import type { Duplex } from 'node:stream';
import { KodaError } from '../../kernel';

// A cursor bounds row count but pg must buffer a complete DataRow before decoding it.
// Reject an oversized frame at its header on the post-authentication plaintext stream.
export function boundFrames(stream: Duplex) {
  const header = Buffer.alloc(5);
  let filled = 0;
  let remaining = 0;
  stream.prependListener('data', (chunk: Buffer) => {
    let offset = 0;
    while (offset < chunk.length) {
      if (remaining) {
        const skip = Math.min(remaining, chunk.length - offset);
        offset += skip;
        remaining -= skip;
        continue;
      }
      const copied = chunk.copy(header, filled, offset, offset + header.length - filled);
      filled += copied;
      offset += copied;
      if (filled !== header.length) return;
      filled = 0;
      const size = header.readUInt32BE(1);
      if (size < 4 || size > 8 * 1024 * 1024) {
        stream.destroy(new KodaError('net.too_large'));
        return;
      }
      remaining = size - 4;
    }
  });
}
