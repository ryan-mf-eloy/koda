import { monitorEventLoopDelay } from 'node:perf_hooks';
import { join } from 'node:path';
import { it, expect, vi, onTestFinished } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import { createDomainBus, realClock } from '../../kernel';
import { createNodePtyBridge, createTerminals } from '../../terminals';
import { createRedactor } from '../../secrets';
import { createLocalWorkspace } from '../../workspace';
import { streamingSpawnerOf } from './streaming-spawner';

const bench = process.env['KODA_PTY_BENCH'] === '1';
const owner = { principal: 'local-desktop', clientId: 'desktop' } as const;
it.runIf(bench)(
  'L27 AC 11 B24, L20 AC 17, L20 AC 33: real standalone host into one terminal stream',
  async () => {
    const t = migratedTestDb();
    const env = { HOME: t.dir, LANG: 'C', SystemRoot: process.env['SystemRoot'] };
    const pty = createNodePtyBridge(realClock, env, join(process.cwd(), 'out/main/pty-host.js'));
    const workspace = createLocalWorkspace({
      clock: realClock,
      token: t.ids.ulid,
      guard: () => 'outside_scope',
      sandbox: 'unsandboxed',
      spawner: streamingSpawnerOf({ spawn: vi.fn() }, process.platform, pty),
      trashDir: t.dir,
    });
    const put = vi.fn(async () => {
      throw new Error('unexpected persistence');
    });
    const sessions = createTerminals({
      ...t,
      clock: realClock,
      env,
      home: t.dir,
      domainBus: createDomainBus(),
      settings: { get: () => 10000 },
      workspace: () => ({ ...workspace, listListeningPorts: async () => [] }),
      projects: () => {
        throw new Error();
      },
      pty,
      redactor: createRedactor(),
      blobs: { put, removeRef: vi.fn(), resolve: () => undefined, verify: async () => 'missing' },
    });
    onTestFinished(async () => {
      await sessions.close();
      t.close();
    });
    const blocks = 80 * 30;
    const source = `if(process.env.CODEX_HOME!==process.cwd()||process.env.UNLISTED)process.exit(2)
process.stdin.once('data',()=>{
let count=0
const frame=Buffer.alloc(65536,120)
const start=performance.now()
function emit(){
if(count===${blocks}){process.stdout.write('',()=>process.exit(0));return}
count++
const next=()=>setTimeout(emit,Math.max(0,start+count*12.5-performance.now()))
if(process.stdout.write(frame))next()
else process.stdout.once('drain',next)
}
emit()
})`;
    const { id, exited } = await sessions.spawnForSignIn({
      cwd: t.dir,
      env: { CODEX_HOME: t.dir },
      argv: [process.execPath, '-e', source],
    });
    const stream = await sessions.service.attachTerminal({ id, after: 0 }, owner);
    let bytes = 0,
      frames = 0;
    const timing = monitorEventLoopDelay({ resolution: 5 });
    timing.enable();
    const start = performance.now();
    const drain = (async () => {
      for await (const frame of stream) {
        if (frame.type !== 'items') continue;
        for (const item of frame.items)
          if (item.kind === 'output') {
            bytes += item.data.replaceAll(/[^x]/g, '').length;
            frames++;
          }
      }
    })();
    await sessions.service.writeTerminal({ id, data: 'go\r' }, owner);
    await drain;
    timing.disable();
    const p99 = timing.percentile(99) / 1e6;
    process.stdout.write(
      JSON.stringify({ bytes, frames, p99, durationMs: performance.now() - start }) + '\n',
    );
    expect(await exited).toBe(0);
    expect(bytes).toBe(blocks * 65536);
    expect(put).not.toHaveBeenCalled();
    expect(p99).toBeLessThanOrEqual(20);
  },
  90000,
);
