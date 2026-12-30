import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { McpServerDraft } from '@koda/contracts/entities/mcp';
import type { HostJobProgress } from '@koda/contracts/entities/hosts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { NPM_INTEGRITY } from '../../../../test/fixtures/m10-host-mcp';
import { call, done, withHostAgent } from './m10-host-agent-fixture';
import { during } from './m10-host-cli-fixture';
import { offeredRuntimes } from './m10-host-runtimes';
import { POLL, turn } from './m4-fixture';

/** Node and uv that Koda brings to a host for its MCP servers (L24b §5.34), in the composed Core. */

/** The vendors of these tests: a folder with the two archives, and what their programs note. */
const vendor = await vi.hoisted(async () => {
  const { mkdtempSync, realpathSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { hostServer, npmCli, uvProgram } = await import('../../../../test/fixtures/m10-host-mcp');
  const { runtimeArchive, runtimePin } = await import('../../../../test/fixtures/runtime-archive');
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'koda-vendor-')));
  hostServer(folder);
  const pack = (kind: 'node' | 'uv', version: string) => {
    const node = `#!/bin/sh
[ "$1" = --version ] && { echo v${version}; exit 0; }
BY="$0" exec "${process.execPath}" "$@"
`;
    const files: Record<string, string> =
      kind === 'node'
        ? { 'bin/node': node, 'lib/node_modules/npm/bin/npm-cli.js': npmCli(folder) }
        : { uv: uvProgram(folder, version) };
    const archive = runtimeArchive({ kind, version, files });
    writeFileSync(join(folder, `${kind}-${version}`), archive);
    const { size: bytes, sha256, url } = runtimePin({ kind, version }, archive);
    return { kind, version, bytes, sha256, url };
  };
  const everywhere = (pin: ReturnType<typeof pack>) =>
    ['linux', 'linux-musl', 'darwin'].flatMap((os) =>
      ['x64', 'arm64'].map((arch) => ({ ...pin, os, arch })),
    );
  const pins = [...everywhere(pack('node', '26.15.0')), ...everywhere(pack('uv', '0.13.16'))];
  return { folder, pins };
});
vi.mock('../../../../resources/managed-runtimes.json', () => ({ default: vendor.pins }));

const start = withHostAgent(() => startFakeProviderServer([...defaultRoutes]));
type There = Awaited<ReturnType<typeof start>>;

let tools: string;
beforeEach(() => {
  tools = realpathSync(mkdtempSync(join(tmpdir(), 'koda-tools-')));
  // The host fetches it by itself. Nothing of these tests reaches a network.
  program(
    'curl',
    `echo "$*" >> "${tools}/curl-log"
to=$(echo "$*" | sed 's/.* -o \\([^ ]*\\) .*/\\1/')
case "$*" in
  *node-v26.15.0*) cp "${tools}/node" "$to" ;;
  *uv-v0.13.16*) cp "${tools}/uv" "$to" ;;
  *) exit 22 ;;
esac`,
  );
  for (const name of ['bwrap', 'sandbox-exec']) program(name, 'exit 1');
  copyFileSync(join(vendor.folder, 'node-26.15.0'), join(tools, 'node'));
  copyFileSync(join(vendor.folder, 'uv-0.13.16'), join(tools, 'uv'));
});
afterEach(() => {
  rmSync(tools, { recursive: true, force: true });
  rmSync(join(vendor.folder, 'install-log'), { force: true });
});
const program = (name: string, script: string) =>
  writeFileSync(join(tools, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
const lines = (file: string) =>
  existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
const fetched = () => lines(join(tools, 'curl-log'));

/** A host without a `node` and without a `uv`. */
const host = () => {
  const PATH = [tools, '/usr/bin', '/bin'].join(delimiter);
  return start({
    ssh: { env: { PATH } },
    // This computer has a Node of its own, and its login shell finds it.
    before: (home) => writeFileSync(join(home, '.profile'), `PATH=${PATH}\n`),
    connections: {
      registries: true,
      transport: {
        checkOAuth: () => Promise.reject(new Error('no sign-in in this test')),
        send: () =>
          Promise.resolve(Response.json({ version: '1.2.0', dist: { integrity: NPM_INTEGRITY } })),
      },
    },
  });
};
const kept = (s: There) => {
  const folder = join(s.home, '.koda/runtime');
  return existsSync(folder) ? readdirSync(folder).sort() : [];
};
async function job(s: There, kind: 'node' | 'uv') {
  const { hosts } = s.t.client;
  const { jobId } = (await hosts.installRuntime({ id: s.id, kind })).value;
  const items: HostJobProgress[] = [];
  for await (const frame of await hosts.job({ jobId })) {
    if (frame.type === 'items') items.push(...frame.items);
    if (frame.type === 'end') break;
  }
  return { steps: [...new Set(items.map(({ step }) => step))], last: items.at(-1) };
}
const create = (s: There, launch: NonNullable<McpServerDraft['launch']>) =>
  during(
    s,
    s.t.client.mcp.createServer({
      ...{ name: launch.kind, transport: 'stdio', scope: { kind: 'workspace' } },
      ...{ hostId: s.id, launch },
    }),
  );
/** Reviewed, turned on and called by a run on the host. */
async function works(s: There, launch: NonNullable<McpServerDraft['launch']>) {
  const { mcp } = s.t.client;
  const { id, configHash } = (await create(s, launch)).value;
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
}

describe.skipIf(process.platform === 'win32')(
  'a host without Node and uv',
  { timeout: 60_000 },
  () => {
    it('L24b AC 56: an npm server gets the managed Node after a yes, and answers a call', async () => {
      const s = await host();
      const { hosts } = s.t.client;
      const npm = { kind: 'npm', name: 'example' } as const;
      await expect(create(s, npm)).rejects.toMatchObject({
        code: 'mcp.runtime_missing',
        data: { message: { params: { tool: 'node' } } },
      });
      expect(fetched()).toEqual([]);
      // What the consent names: it goes to the folder of Koda in the home of the host.
      const before = await hosts.get({ id: s.id });
      expect(before.managedRuntimes).toEqual([]);
      expect(before.offeredRuntimes).toEqual([
        {
          ...{ kind: 'node', version: '26.15.0', directory: '~/.koda/runtime/node-26.15.0' },
          ...{ url: vendor.pins[0]?.url, bytes: vendor.pins[0]?.bytes },
        },
        expect.objectContaining({ kind: 'uv', version: '0.13.16' }),
      ]);

      const { steps, last } = await job(s, 'node');
      expect(last).toMatchObject({ done: true, pct: 100 });
      expect(last).not.toHaveProperty('error');
      expect(steps).toEqual(expect.arrayContaining(['download', 'verify', 'unpack', 'place']));
      expect(kept(s)).toEqual(['node-26.15.0']);
      expect((await hosts.get({ id: s.id })).managedRuntimes).toEqual([
        { kind: 'node', version: '26.15.0', consentedAt: expect.any(String) as string },
      ]);

      await works(s, npm);
      const [first = ''] = lines(join(vendor.folder, 'install-log'));
      expect(first).toContain('--ignore-scripts');
      expect(first).toContain(`BY=${s.home}/.koda/runtime/node-26.15.0/bin/node`);
      expect(fetched()).toHaveLength(1);
    });

    it('L24b AC 56: a server from PyPI does the same with the managed uv', async () => {
      const s = await host();
      await job(s, 'uv');
      await works(s, { kind: 'pypi', name: 'example', version: '1.2.0' });
      const steps = lines(join(vendor.folder, 'install-log'));
      expect(steps).toHaveLength(3);
      expect(steps[2]).toContain('pip install --require-hashes --only-binary :all:');
      for (const step of steps) expect(step).toContain(`BY=${s.home}/.koda/runtime/uv-0.13.16/uv`);
    });

    it('L24b AC 56: with one other byte there is no runtime, no consent and no server', async () => {
      const s = await host();
      const wrong = readFileSync(join(tools, 'node'));
      wrong.writeUInt8(wrong.readUInt8(40) ^ 1, 40);
      writeFileSync(join(tools, 'node'), wrong);
      const { last } = await job(s, 'node');
      // This computer reaches no vendor in a test, so its own download does not help either.
      expect(last).toMatchObject({ done: true, error: { code: 'host.install_failed' } });
      expect(kept(s)).toEqual([]);
      expect((await s.t.client.hosts.get({ id: s.id })).managedRuntimes).toEqual([]);
      await expect(create(s, { kind: 'npm', name: 'example' })).rejects.toMatchObject({
        code: 'mcp.runtime_missing',
      });
    });

    it('brings the version of a later Koda when it is needed, but no other major without a yes', async () => {
      const s = await host();
      await job(s, 'node');
      const consented = (version: string) =>
        s.t.db
          .prepare('update hosts set managed_runtimes = ? where id = ?')
          .run(JSON.stringify({ node: { version, consentedAt: 5 } }), s.id);
      rmSync(join(s.home, '.koda/runtime'), { recursive: true });
      consented('25.0.0');
      const npm = { kind: 'npm', name: 'example' } as const;
      await expect(create(s, npm)).rejects.toMatchObject({ code: 'mcp.runtime_missing' });
      expect(kept(s)).toEqual([]);
      consented('26.1.0');
      await create(s, npm);
      expect(kept(s)).toEqual(['node-26.15.0']);
      // The day of the yes stays the one on which a person said it.
      expect((await s.t.client.hosts.get({ id: s.id })).managedRuntimes).toEqual([
        { kind: 'node', version: '26.15.0', consentedAt: new Date(5).toISOString() },
      ]);
    });

    it('is not begun on a host that is away or archived', async () => {
      const s = await host();
      const { hosts } = s.t.client;
      s.fake.link.cut({ refuse: true });
      await expect
        .poll(async () => {
          s.t.clock.advance(50);
          return (await hosts.get({ id: s.id })).linkState;
        }, POLL)
        .not.toBe('online');
      const asked = () => during(s, hosts.installRuntime({ id: s.id, kind: 'node' }));
      await expect(asked()).rejects.toMatchObject({
        code: expect.stringMatching(/^host\./) as string,
      });
      await hosts.archive({ id: s.id });
      await expect(asked()).rejects.toMatchObject({ code: 'host.not_found' });
      expect(kept(s)).toEqual([]);
    });
  },
);

describe('what a host is offered', () => {
  const of = (os: string, arch: string, more: object = {}) =>
    offeredRuntimes({ capabilities: { os, arch, ...more } as never }).map(({ kind }) => kind);

  it('is nothing where no build runs', () => {
    expect(of('Linux', 'x86_64', { glibc: '2.31' })).toEqual(['node', 'uv']);
    expect(of('Linux', 'aarch64')).toEqual(['node', 'uv']);
    expect(of('Darwin', 'arm64', { osVersion: '15.1' })).toEqual(['node', 'uv']);
    // Node does not run on a macOS before 13. uv does.
    expect(of('Darwin', 'arm64', { osVersion: '12.7' })).toEqual(['uv']);
    expect(of('FreeBSD', 'amd64')).toEqual([]);
    expect(of('Windows', 'x64')).toEqual([]);
    expect(offeredRuntimes({ capabilities: null })).toEqual([]);
  });
});
