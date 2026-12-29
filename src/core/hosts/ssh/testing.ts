import { connect } from 'node:net';
import { once } from 'node:events';
import ssh2 from 'ssh2';
import { realClock } from '../../kernel';
import { makeSshKey, startFakeSsh, type FakeSshOptions } from '../../../../test/fake-ssh';
import type { HostLink } from '../ports';
import { openConnection } from './connection';
import { createHostLink } from './link';
import { createChannelPool } from './pool';

/** A link to a fake host whose commands run in a real shell of this computer. */
export async function fakeLink(
  options: Partial<FakeSshOptions> & { platform?: HostLink['platform'] } = {},
) {
  const { platform = 'posix', ...rest } = options;
  const pair = makeSshKey();
  const key = ssh2.utils.parseKey(pair.privateKey);
  if (key instanceof Error) throw key;
  const host = await startFakeSsh({ users: { ada: { keys: [pair.publicKey] } }, ...rest });
  const abort = new AbortController();
  const open = async () => {
    const socket = connect(host.port, host.host);
    await once(socket, 'connect');
    return openConnection(
      {
        transport: socket,
        username: 'ada',
        knownKinds: [],
        check: () => undefined,
        credentials: () => Promise.resolve({ username: 'ada', keys: [key] }),
        signal: abort.signal,
      },
      realClock,
    );
  };
  const first = await open();
  const pool = createChannelPool({ first, clock: realClock, more: open, onUse: () => undefined });
  const link = createHostLink({
    hostId: 'hst_fake',
    namespace: '01J0000000000000000000HOST',
    platform,
    first,
    pool,
  });
  return {
    host,
    link,
    async close() {
      pool.end();
      await host.close();
    },
  };
}
