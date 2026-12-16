import { existsSync, readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { it, expect } from 'vitest';
import { createMcpLauncher } from './index';
import { desktop } from '../../../../test/fixtures/mcp-launch/testing';
import { harness } from '../../../../test/fixtures/mcp-launch/harness';
import { createProcesses } from '../../processes';
import { createSandbox, createSrtBackend } from '../../sandbox';
import { createEgressProxy, randomToken } from '../../egress-proxy';
import { realClock } from '../../kernel';
import { sandboxOrSkip } from '../../kernel/testing';
import { isListedEnvName, isNeverPassed } from '../../secrets';

it.skipIf(process.platform === 'win32')(
  'L15 AC 31 confines a supervised server to its own data directory',
  async (ctx) => {
    const h = await harness();
    const processes = createProcesses({
      ...h,
      clock: realClock,
      bootId: h.ids.ulid(),
      envPolicy: { isAllowedName: (name) => isListedEnvName(name) && !isNeverPassed(name) },
    });
    const backend = createSrtBackend();
    const sandbox = createSandbox({
      platform: process.platform,
      probe: processes.probe,
      backend,
      logger: h.logger,
      context: () => ({ home: h.home, dataDirs: [join(h.home, 'denied')], denylist: [] }),
      listDir: (path) => (existsSync(path) ? readdirSync(path) : []),
      osRelease: () => null,
      ripgrep: () => import('@vscode/ripgrep').then((m) => m.rgPath),
    });
    const status = await sandbox.probe();
    if (status !== 'active') {
      await h.cleanup();
      sandboxOrSkip(false, ctx, sandbox.reason() ?? status);
      return;
    }
    processes.setConfiner(sandbox);
    const proxy = createEgressProxy({
      policy: {
        decide: () => ({ allow: false, reason: 'not_allowed', hostClass: 'write-capable' }),
      },
      approvals: { raise: () => {} },
      events: { blocked: () => {} },
      token: randomToken,
      logger: h.logger,
      dialer: {
        connect: async () => {
          throw new Error('network not expected');
        },
      },
    });
    const m = createMcpLauncher({
      ...h,
      sandbox,
      mcpSpawner: processes.spawner,
      openEgress: (id) => proxy.open({ runId: id, agentId: id }),
    });
    ctx.onTestFinished(async () => {
      await m.close();
      await proxy.close();
      await backend.reset();
      await h.cleanup();
    });
    const forbidden = join(h.home, 'other.txt');
    const source = `
      const fs = require('node:fs');
      function write(path) {
        try { fs.appendFileSync(path, 'attempt'); return true; }
        catch { return false; }
      }
      fs.writeFileSync('permitted.txt', 'ok');
      const result = { created:write(process.argv[2]), modified:write(__filename) };
      process.stdout.write(JSON.stringify(result));
      process.stdin.resume();
    `;
    await writeFile(h.script, source);
    const { value: s } = await m.createServer(
      { ...h.draft, sandbox: true, args: [h.script, forbidden] },
      desktop,
    );
    await m.consent({ id: s.id, configHash: s.configHash }, desktop);
    const lease = await m.acquire(s.id, 'preview');
    const peer = h.peers[0];
    if (peer?.transport !== 'stdio') throw new Error('missing peer');
    const result = await new Promise<string>((resolve) => {
      peer.child.stdout?.once('data', (b) => resolve(String(b)));
      void peer.child.exited.then(() => resolve('exit'));
    });
    expect(result).not.toBe('exit');
    // A new path can live only in bubblewrap's private tmpfs. The script is a real mount.
    expect(result).toMatch(/^\{"created":(?:true|false),"modified":false\}$/);
    if (process.platform === 'darwin') expect(result).toContain('"created":false');
    expect(await readFile(h.script, 'utf8')).toBe(source);
    expect(existsSync(forbidden)).toBe(false);
    expect(await readFile(join(h.root, 'data', s.id, 'permitted.txt'), 'utf8')).toBe('ok');
    lease.release();
  },
);
it.skipIf(process.platform !== 'win32')(
  'L15 AC 2 passes batch arguments through delayed environment variables on Windows',
  async ({ onTestFinished }) => {
    const h = await harness();
    onTestFinished(h.cleanup);
    const cmd = join(h.home, 'fixture & spaces.cmd');
    await writeFile(cmd, '@echo off\r\nset KODA_ARG_1\r\n');
    const arg = 'a & echo bad > injected.txt %PATH%';
    const { value: s } = await h.m.createServer(
      { ...h.draft, launch: { kind: 'binary', command: cmd }, args: [arg] },
      desktop,
    );
    await h.m.consent({ id: s.id, configHash: s.configHash }, desktop);
    const lease = await h.m.acquire(s.id, 'preview');
    const peer = h.peers[0];
    if (peer?.transport !== 'stdio') throw new Error('missing peer');
    let output = '';
    peer.child.stdout?.on('data', (chunk) => (output += String(chunk)));
    const status = await peer.child.exited;
    expect(status.exitCode).toBe(0);
    expect(output).toContain('KODA_ARG_1=' + arg);
    expect(existsSync(join(h.root, 'data', s.id, 'injected.txt'))).toBe(false);
    lease.release();
  },
);
