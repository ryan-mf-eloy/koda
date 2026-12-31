import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { powershell } from '../../../../test/fake-windows/runner';
import { fakeBuilds, smallBundle } from '../../../../test/fixtures/folder-host';
import { createIdGenerator, realClock } from '../../kernel';
import { createHostInstaller } from '../install';
import { metricsRequest, readMetrics } from '../metrics/read';
import { probeHost } from '../probe';
import { runScript } from '../script';
import { realWindows, type RealWindows } from './testing-real';

/**
 * What a user who is no administrator may ask Windows over SSH (L24b §5.30, R5578). WMI answers
 * such a user nothing, so every script of Koda has to do without it.
 */

const LONG = 180_000;
const signal = new AbortController().signal;

describe.each([
  { tier: 'winsup', blocked: false },
  { tier: 'powershell', blocked: true },
] as const)('a user without rights on a real Windows host with $tier', ({ tier, blocked }) => {
  let host: RealWindows;
  let cwd: string;
  beforeAll(async () => {
    host = await realWindows(blocked);
    cwd = host.folder('plain');
  }, LONG);
  afterAll(() => host?.close());

  it(
    'L24b AC 50: hears the code of a program, whatever the shell of the user makes of it',
    { timeout: LONG },
    async () => {
      const ends = (code: number) => ({
        argv: ['cmd.exe', '/d', '/c', `echo why>&2& exit ${code.toString()}`],
        ...{ cwd, env: {} },
      });
      for (const code of [0, 2, 300]) {
        const { stdout, stderr, exited } = await host.driver.run(ends(code), { class: 'short' });
        stdout.resume();
        expect((await text(stderr)).trim()).toBe('why');
        expect((await exited).code).toBe(code);
      }
      const id = `prc_01J00000000000000000000${blocked ? '1' : '0'}90`;
      const pty = { cols: 80, rows: 24, term: 'xterm-256color' };
      const terminal = await host.driver.terminal(id, ends(4), pty);
      terminal.stdout.resume();
      expect((await terminal.exited).code).toBe(4);
      await host.driver.discard([id]);
    },
  );

  it('L20 §5.12: sees who listens, and whose child that is', { timeout: LONG }, async () => {
    const server = createServer().listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    try {
      const found = await host.driver.native?.listeners();
      expect(found?.sockets).toContainEqual({ address: '127.0.0.1', port, pid: process.pid });
      expect(found?.processes).toContainEqual({
        ...{ pid: process.pid, parent: process.ppid },
        name: expect.stringMatching(/^node\.exe$/i) as string,
      });
    } finally {
      server.close();
    }
  });

  it.runIf(tier === 'winsup')(
    'L24b §5.9: gets the numbers of the host',
    { timeout: LONG },
    async () => {
      const { command, input } = metricsRequest('windows');
      const look = () =>
        runScript(host.link.exec, command, input, { timeoutMs: 60_000 }, realClock);
      const first = readMetrics((await look()).stdout, undefined, 'then');
      const { metrics } = readMetrics((await look()).stdout, first.cpu, 'now');
      expect(metrics).toEqual({
        cpuPct: expect.any(Number) as number,
        memUsedBytes: expect.any(Number) as number,
        memTotalBytes: expect.any(Number) as number,
        diskFreeBytes: expect.any(Number) as number,
        diskTotalBytes: expect.any(Number) as number,
        load1: null,
        at: 'now',
      });
      expect((await probeHost(host.link, realClock)).memTotalBytes).toBe(metrics.memTotalBytes);
    },
  );

  it.runIf(tier === 'winsup')(
    'L24b §5.33.5: gets a task that starts Koda at the login, and takes it away again',
    { timeout: LONG },
    async () => {
      const installer = createHostInstaller({
        builds: fakeBuilds(smallBundle()),
        ids: createIdGenerator(realClock),
      });
      const { namespace, home } = host.driver;
      const there = { ...host.driver, target: 'win32-x64' } as const;
      const place = { os: 'windows', home, namespace, path: null, loopback: true } as const;
      const tasks = () =>
        powershell(
          `Get-ScheduledTask -TaskPath '\\Koda\\' -ErrorAction SilentlyContinue | ForEach-Object { "$($_.TaskName) $($_.Triggers[0].CimClass.CimClassName) $($_.Principal.LogonType)" }; exit 0`,
        ).trim();
      await expect(installer.installBoot(there, place, signal)).resolves.toMatchObject({
        startsAt: 'login',
      });
      expect(tasks()).toBe(`core-${namespace} MSFT_TaskLogonTrigger Interactive`);
      await installer.removeBoot(there, signal);
      expect(tasks()).toBe('');
      // Again, and where it never was.
      await installer.removeBoot(there, signal);
    },
  );
});
