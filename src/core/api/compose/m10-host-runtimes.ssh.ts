import { basename } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import {
  hasHostBundle,
  nodeArchive,
  shelf,
  thisRelease,
} from '../../../../test/fixtures/host-bundle';
import { npmRegistry, SCRIPT_RAN } from '../../../../test/fixtures/npm-registry';
import { buildImage, startSshContainer, type SshContainer } from '../../../../test/ssh-container';
import { managedRuntimePin } from '../../mcp';
import { call, done, withHostAgent } from './m10-host-agent-fixture';
import { during } from './m10-host-cli-fixture';
import { POLL, turn } from './m4-fixture';

/**
 * An npm server on a computer without Node, behind OpenSSH (L24b §5.34): the Node of the vendor, its
 * npm, and a registry inside the container.
 */

const HOME = '/home/dev';
const pin = managedRuntimePin('node', { os: 'linux', arch: 'x64' });
const NODE = `${HOME}/.koda/runtime/node-${pin.version}/bin/node`;

describe.runIf(hasHostBundle)('an npm server on a host without Node', { timeout: 180_000 }, () => {
  let container: SshContainer;
  let registry: Awaited<ReturnType<typeof npmRegistry>>;
  beforeAll(async () => {
    container = await startSshContainer({ image: await buildImage('host') });
    await shelf(container, { [basename(pin.url)]: nodeArchive(basename(pin.url)) });
  }, 600_000);
  afterAll(() => container?.close());

  const start = withHostAgent(
    () => startFakeProviderServer([...defaultRoutes]),
    () => ({
      key: container.key,
      server: {
        ...container.link,
        username: 'dev',
        hostKey: { fingerprint: container.hostFingerprint },
        link: container.link,
        home: HOME,
      },
    }),
  );
  const has = async (path: string) =>
    (await container.exec(['test', '-e', path], { user: 'dev' })).code === 0;

  it('L24b AC 56: takes the Node of Koda after a yes, and answers a call', async () => {
    const release = thisRelease();
    const s = await start({
      resourcesDir: release.resourcesDir,
      connections: {
        registries: true,
        transport: {
          checkOAuth: () => Promise.reject(new Error('no sign-in in this test')),
          send: () =>
            Promise.resolve(
              Response.json({ version: registry.version, dist: { integrity: registry.integrity } }),
            ),
        },
      },
    });
    registry = await npmRegistry(container, s.t.clock.now());
    const { hosts, mcp } = s.t.client;
    const create = () =>
      during(
        s,
        mcp.createServer({
          ...{ name: 'example', transport: 'stdio', scope: { kind: 'workspace' } },
          ...{ hostId: s.id, launch: { kind: 'npm', name: registry.name } },
        }),
      );
    await expect(create()).rejects.toMatchObject({ code: 'mcp.runtime_missing' });
    expect(await has(`${HOME}/.koda/runtime`)).toBe(false);

    const { jobId } = (await hosts.installRuntime({ id: s.id, kind: 'node' })).value;
    let last: unknown;
    for await (const frame of await hosts.job({ jobId })) {
      if (frame.type === 'items') last = frame.items.at(-1);
      if (frame.type === 'end') break;
    }
    expect(last).toEqual(expect.objectContaining({ done: true, pct: 100 }));
    expect(last).not.toHaveProperty('error');
    await registry.open(NODE);

    const { id, configHash } = (await create()).value;
    expect(await registry.asked()).toEqual([
      expect.stringContaining('GET /example'),
      expect.stringContaining('.tgz'),
    ]);
    // The script of the package did not run in the review.
    expect(await has(SCRIPT_RAN)).toBe(false);
    await mcp.consent({ id, configHash });
    const { value } = await during(s, mcp.previewTools({ id }));
    await mcp.setEnabled({ id, enabled: true, toolsHash: value.toolsHash });
    await s.t.load([turn([call(value.tools[0]?.exposedName ?? '', {})]), done]);
    const { runId } = await s.send(await s.session(), 'Look');
    if (!runId) throw new Error('nothing started');
    await expect
      .poll(() => {
        s.t.clock.advance(50);
        return s.run(runId);
      }, POLL)
      .toMatchObject({ status: 'completed' });
    expect(s.calls(runId)).toMatchObject([{ status: 'done' }]);
    expect(await s.results()).toContain(`${NODE} v${pin.version}`);
  });
});
