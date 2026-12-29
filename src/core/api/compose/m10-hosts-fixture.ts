import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, onTestFinished } from 'vitest';
import {
  makeSshKey,
  startFakeSsh,
  type FakeSsh,
  type FakeSshOptions,
} from '../../../../test/fake-ssh';
import { POLL, type Desktop } from './m4-fixture';

type HostId = `hst_${string}`;

/** SSH servers of this computer for a composed desktop, and the key that opens them. */
export function hostsOf(t: Desktop) {
  const pair = makeSshKey();
  const folder = join(t.home, '.ssh');
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const keyPath = join(folder, 'test_key');
  writeFileSync(keyPath, pair.privateKey, { mode: 0o600 });

  async function server(options: Partial<FakeSshOptions> = {}): Promise<FakeSsh> {
    const fake = await startFakeSsh({ users: { ada: { keys: [pair.publicKey] } }, ...options });
    onTestFinished(() => fake.close());
    return fake;
  }
  async function add(name: string, fake: FakeSsh): Promise<HostId> {
    const { host: address, port } = fake;
    const login = { username: 'ada', auth: 'key' as const, keyPath };
    const { value } = await t.client.hosts.create({ host: { name, address, port, ...login } });
    return value.id;
  }
  const state = async (id: HostId) => (await t.client.hosts.get({ id })).linkState;
  const reaches = (id: HostId, wanted: string) => expect.poll(() => state(id), POLL).toBe(wanted);

  return {
    server,
    add,
    state,
    reaches,
    /** As a person does it: connect, look at the key, say yes. */
    async trust(id: HostId, fake: FakeSsh) {
      await t.client.hosts.connect({ id }).catch(() => undefined);
      await reaches(id, 'awaiting_trust');
      await t.client.hosts.trustKey({ id, sha256: fake.hostKey.fingerprint });
      await reaches(id, 'online');
    },
  };
}
