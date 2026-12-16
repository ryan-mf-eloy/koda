import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { beforeEach, expect, it, vi } from 'vitest';
import { live } from '../../../scripts/check-integrations-live.ts';

const fake = vi.hoisted(() => ({ lookup: vi.fn(), get: vi.fn() }));
vi.mock('node:dns/promises', () => ({ lookup: fake.lookup }));
vi.mock('node:https', () => ({ get: fake.get }));
beforeEach(() => {
  vi.clearAllMocks();
});
const url = 'https://api.github.com/';
const publicAnswer = { address: '8.8.8.8', family: 4 };
function respond(statusCode: number, body: string) {
  fake.lookup.mockResolvedValue([publicAnswer]);
  fake.get.mockImplementationOnce((_opts: unknown, callback: (res: PassThrough) => void) => {
    const stream = Object.assign(new PassThrough(), { statusCode });
    callback(stream);
    stream.end(body);
    return new EventEmitter();
  });
}
it('L16 AC 14 rejects unlisted destinations before DNS and refuses mixed public/private answers', async () => {
  await expect(live('https://unexpected.test/')).rejects.toThrow();
  expect(fake.lookup).not.toHaveBeenCalled();
  fake.lookup.mockResolvedValue([publicAnswer, { address: '127.0.0.1', family: 4 }]);
  await expect(live(url)).rejects.toThrow();
  expect(fake.get).not.toHaveBeenCalled();
});
it('L16 AC 14 pins TLS to a public address without forwarding credentials or following redirects', async () => {
  respond(302, '');
  expect(await live(url)).toEqual({ status: 302 });
  expect(fake.get).toHaveBeenCalledTimes(1);
  expect(fake.get.mock.calls[0]?.[0]).toMatchObject({
    hostname: publicAnswer.address,
    servername: 'api.github.com',
    path: '/',
    agent: false,
  });
  expect(fake.get.mock.calls[0]?.[0].headers).toEqual({
    host: 'api.github.com',
    'user-agent': 'Koda-Integration-Check',
  });
  respond(
    200,
    JSON.stringify({ current_user_url: 'https://api.github.com/user', unknown: 'ignored' }),
  );
  expect(await live(url)).toEqual({
    status: 200,
    fields: { current_user_url: 'https://api.github.com/user' },
  });
  respond(200, '<html/>');
  await expect(live(url)).rejects.toThrow('invalid metadata');
  respond(200, 'a'.repeat(8 * 1024 * 1024 + 1));
  await expect(live(url)).rejects.toThrow('response too large');
});
