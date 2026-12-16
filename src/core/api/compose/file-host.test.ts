import { exactDropIdentity } from '@koda/contracts/host-bridge';
import { lstatSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { tempDir } from '../../kernel/testing';
import { fileHost } from './file-host';

const client = { clientId: 'sender', kind: 'desktop', principal: 'local-desktop' } as const;
function setup() {
  const deps = {
    paths: { grant: vi.fn(() => ['a'.repeat(22)]) },
    allowed: vi.fn(() => true),
    resolveBlob: vi.fn(async () => null),
    resolveFrame: vi.fn(async () => null),
    resolveMcp: vi.fn(async () => null),
  };
  return { ...fileHost(deps), deps };
}

it('L03 AC 27: accepts the complete live desktop drop or issues no grants', async ({
  onTestFinished,
}) => {
  const { call, recordClient, deps } = setup();
  const dir = tempDir();
  onTestFinished(dir.cleanup);
  const file = join(dir.path, 'attach.md');
  writeFileSync(file, 'text');
  const identity = exactDropIdentity(lstatSync(file, { bigint: true }));
  const { size } = identity;
  const request = { paths: [file], clientId: client.clientId };
  const grant = () => call('paths.grant', { ...request, identities: [identity] });
  const error = { code: 'path.grant_invalid' };
  recordClient('connected', { ...client, kind: 'dev-attach' });
  await expect(grant()).rejects.toMatchObject(error);
  recordClient('connected', client);
  await expect(call('paths.grant', request)).rejects.toMatchObject(error);
  await expect(
    call('paths.grant', {
      ...request,
      paths: [file, file],
      identities: [identity, { ...identity, size: size + 1 }],
    }),
  ).rejects.toMatchObject(error);
  deps.allowed.mockReturnValueOnce(false);
  await expect(grant()).rejects.toMatchObject(error);
  const stale = grant();
  recordClient('disconnected', client);
  recordClient('connected', client);
  await expect(stale).rejects.toMatchObject(error);
  expect(deps.paths.grant).not.toHaveBeenCalled();
  await expect(grant()).resolves.toEqual({ tokens: ['a'.repeat(22)] });
  expect(deps.paths.grant).toHaveBeenCalledWith(
    [{ path: file, kind: 'file', identity }],
    client.clientId,
  );
});
it('only an active desktop port may resolve a frame and an obsolete reader gets no bytes', async () => {
  const { call, recordClient, deps } = setup();
  const id = 'b'.repeat(32);
  const clientId = client.clientId;
  await expect(call('frames.resolve', { id, clientId })).resolves.toBeNull();
  recordClient('connected', client);
  await expect(call('frames.resolve', { id })).resolves.toBeNull();
  expect(deps.resolveMcp).not.toHaveBeenCalled();
  await expect(call('frames.resolve', { id, clientId })).resolves.toBeNull();
  expect(deps.resolveMcp).toHaveBeenCalledWith({ id, clientId });
  await expect(call('blobs.resolve', { id })).rejects.toMatchObject({ code: 'rpc.invalid_input' });
  expect(deps.resolveBlob).not.toHaveBeenCalled();
  const frame = vi.fn(async () => ({ size: 1, mime: 'text/plain', data: 'YQ==' }));
  const host = fileHost({ ...deps, resolveFrame: frame });
  host.recordClient('connected', client);
  const reading = host.call('artifacts.resolveFrame', { token: id, clientId, path: 'index.html' });
  host.clear();
  await expect(reading).resolves.toBeNull();
  expect(frame).toHaveBeenCalledOnce();
});
