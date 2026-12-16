import { lookup } from 'node:dns/promises';
import { get } from 'node:https';
import * as z from 'zod';
import { classifyAddress } from '../src/contracts/security/ip.ts';
import { baseline, publicFields, type PublicProbe } from './check-integrations-report.ts';

const maxBody = 8 * 1024 * 1024;
const timeout = 8000;
export const live: PublicProbe = async (url) => {
  const expected = await baseline(url);
  const target = new URL(url);
  const signal = AbortSignal.timeout(timeout);
  const addresses = await lookup(target.hostname, { all: true });
  const first = addresses[0];
  if (!first || addresses.some((a) => classifyAddress(a.address) !== 'global'))
    throw new Error('unapproved address');
  return new Promise((resolve, reject) => {
    const req = get(
      {
        hostname: first.address,
        servername: target.hostname,
        headers: { host: target.hostname, 'user-agent': 'Koda-Integration-Check' },
        path: target.pathname + target.search,
        agent: false,
        signal,
      },
      (response) => {
        const status = response.statusCode ?? 0;
        if (!expected.fields || status !== 200) {
          response.destroy();
          resolve({ status });
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('error', reject);
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBody) response.destroy(new Error('response too large'));
          else chunks.push(chunk);
        });
        response.on('end', () => {
          try {
            const input: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const body = z.record(z.string(), z.unknown()).parse(input);
            const record =
              target.hostname === 'pypi.org'
                ? z.record(z.string(), z.unknown()).parse(body.info)
                : body;
            const fields = publicFields.parse(
              Object.fromEntries(
                Object.keys(expected.fields ?? {})
                  .filter((k) => Object.hasOwn(record, k))
                  .map((k) => [k, record[k]]),
              ),
            );
            resolve({ status, fields });
          } catch {
            reject(new Error('invalid metadata'));
          }
        });
      },
    );
    req.on('error', reject);
  });
};
