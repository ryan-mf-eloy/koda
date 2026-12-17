import { Buffer } from 'node:buffer';
import { createHmac } from 'node:crypto';
import { expect, it } from 'vitest';
import { signRow } from './mac';

it('L03 AC 30 preserves the original signed bytes for stored rows', () => {
  const synthetic = Buffer.alloc(32, 7);
  for (const [table, name, version, bytes] of [
    ['tool_definitions', 'read_file', 1, Buffer.from('[null,1]')],
    ['表', 'café\u0000𐐷', 0, Buffer.alloc(0)],
    ['a\ud800', '\udc00b', Number.MAX_SAFE_INTEGER, Buffer.from([0, 255, 128])],
  ] as const) {
    const separator = Buffer.from([0]);
    const previous = createHmac('sha256', synthetic)
      .update(Buffer.from(table, 'utf8'))
      .update(separator)
      .update(Buffer.from(name, 'utf8'))
      .update(separator)
      .update(Buffer.from(String(version), 'utf8'))
      .update(separator)
      .update(bytes)
      .digest('base64');
    const actual = signRow('vk_fixture', synthetic, table, name, version, bytes);
    expect(actual === `vk_fixture:${version}:${previous}`).toBe(true);
  }
});
