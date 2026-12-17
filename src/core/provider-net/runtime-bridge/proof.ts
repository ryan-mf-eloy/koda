import { Buffer } from 'node:buffer';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import * as z from 'zod';
import { KodaError } from '../../kernel';

export const reject = () => new KodaError('runtime.hook_unreachable');
export type Random = (size: number) => Buffer;
export interface Identity {
  processId: string;
  key: Buffer;
}
export interface Challenge {
  nonceC: Buffer;
  nonceS: Buffer;
}
export const bytes = z
  .string()
  .regex(/^[\w-]{43}$/)
  .transform((value) => Buffer.from(value, 'base64url'));
const processName = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export function random32(random: Random) {
  const b = random(32);
  if (b.length !== 32) throw reject();
  return b;
}
export function encode(identity: Identity) {
  return processName.parse(identity.processId) + '.' + identity.key.toString('base64url');
}
export function decode(text: string): Identity {
  const parsed = z.tuple([processName, bytes]).safeParse(text.split('.'));
  if (!parsed.success) throw reject();
  const [processId, key] = parsed.data;
  return { processId, key };
}
export function same(a: string, b: unknown) {
  if (typeof b !== 'string' || a.length !== b.length) return false;
  const actual = Buffer.from(b),
    expected = Buffer.from(a);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
export function proof({ key, processId }: Identity, c: Challenge, role: 'client' | 'server') {
  // L24b §5.14 uses two zero-length metadata fields for this protocol.
  return createHmac('sha256', key)
    .update('koda-bridge-v1')
    .update(processId)
    .update(c.nonceC)
    .update(c.nonceS)
    .update(Buffer.alloc(8))
    .update(role)
    .digest('base64url');
}
export function mac(
  { key }: Identity,
  c: Challenge,
  dir: 'req' | 'res',
  path: string,
  body: Buffer,
) {
  // One exchange per proved connection. Never reset a counter on a reusable socket.
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(1n);
  return createHmac('sha256', key)
    .update(dir)
    .update(c.nonceC)
    .update(c.nonceS)
    .update(counter)
    .update('POST')
    .update(path)
    .update(createHash('sha256').update(body).digest())
    .digest('base64url');
}
export async function readBounded(input: NodeJS.ReadableStream, limit: number) {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of input) {
    const b = Buffer.from(chunk as Uint8Array);
    size += b.length;
    if (size > limit) throw reject();
    parts.push(b);
  }
  return Buffer.concat(parts);
}
