import type { KodaClient } from '@koda/contracts/rpc';
import { createHarness, fixtureId } from './test-harness';
import type { RepoDetails } from '../code';

const id = fixtureId('rep', 'acme-web');
export const exampleRepo: RepoDetails = {
  id,
  name: 'web',
  owner: 'acme',
  host: 'github',
  hostId: fixtureId('hst', 'local'),
  defaultBranch: 'main',
  remoteName: 'origin',
  objectFormat: 'sha256',
  trust: 'trusted',
  forgeStatus: { state: 'ok' },
  worktrees: [
    {
      id: fixtureId('wtr', 'wt-checkout'),
      repoId: id,
      name: 'checkout',
      branch: 'test',
      baseBranch: 'main',
      primary: true,
      added: 1,
      removed: 2,
      status: 'idle',
      state: 'ready',
      setupState: 'none',
      sessionIds: [],
    },
  ],
};

/** Advertise only the test peer's additional procedures through the production loopback. */
export function codePeer(handlers: Partial<KodaClient['code']>) {
  return createHarness({
    target: 'web',
    client: ({ client }) => {
      const { system } = client;
      const extend = (current: string[]) => [
        ...new Set([...current, ...Object.keys(handlers).map((name) => 'code.' + name + '@0.7')]),
      ];
      return {
        ...client,
        code: { ...client.code, ...handlers },
        system: {
          ...system,
          hello: async (...args: Parameters<typeof system.hello>) => {
            const hello = await system.hello(...args);
            return { ...hello, capabilities: extend(hello.capabilities) };
          },
          boot: async (...args: Parameters<typeof system.boot>) => {
            const boot = await system.boot(...args);
            return {
              ...boot,
              hello: { ...boot.hello, capabilities: extend(boot.hello.capabilities) },
            };
          },
        },
      };
    },
  });
}
