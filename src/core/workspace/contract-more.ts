import { promises as fsp } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import type { WorkspaceFixture } from './contract';
import { WATCH_STARTUP_MS } from './local/watch';
import { purgeTrash } from './local/tree-ops';
import type { SearchMatch, WatchEvent } from './ports';

/** The rest of the `Workspace` contract suite: tree operations, search, processes, watch, ports. */

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (error) {
    return (error as { code?: string }).code ?? 'unknown';
  }
  return 'ok';
}

async function collect(it: AsyncIterable<SearchMatch>): Promise<SearchMatch[]> {
  const out: SearchMatch[] = [];
  for await (const m of it) out.push(m);
  return out;
}

const DAY = 86_400_000;

export function moreWorkspaceCases(fixture: () => WorkspaceFixture) {
  it('move refuses an existing target unless overwrite, and both ends are checked', async () => {
    const f = fixture();
    await fsp.writeFile(join(f.root, 'a'), 'A');
    await fsp.writeFile(join(f.root, 'b'), 'B');
    expect(await codeOf(f.ws.move(join(f.root, 'a'), join(f.root, 'b')))).toBe(
      'tool.invalid_input',
    );
    await f.ws.move(join(f.root, 'a'), join(f.root, 'b'), { overwrite: true });
    expect(await fsp.readFile(join(f.root, 'b'), 'utf8')).toBe('A');
    expect(await codeOf(f.ws.move(join(f.root, 'b'), join(f.outside, 'b')))).toBe(
      'guardrail.outside_scope',
    );
  });

  it('copy copies a tree and copies symlinks as links, never following them', async () => {
    const f = fixture();
    await fsp.mkdir(join(f.root, 'src'));
    await fsp.writeFile(join(f.root, 'src', 'f.txt'), 'F');
    await fsp.symlink('f.txt', join(f.root, 'src', 'l'));
    await f.ws.copy(join(f.root, 'src'), join(f.root, 'dst'), {
      recursive: true,
      overwrite: false,
    });
    expect(await fsp.readFile(join(f.root, 'dst', 'f.txt'), 'utf8')).toBe('F');
    expect(await fsp.readlink(join(f.root, 'dst', 'l'))).toBe('f.txt');
    expect(
      await codeOf(
        f.ws.copy(join(f.root, 'src'), join(f.root, 'dst'), { recursive: true, overwrite: false }),
      ),
    ).toBe('tool.invalid_input');
  });

  it('symlink keeps the link and its resolved target inside the root', async () => {
    const f = fixture();
    await f.ws.symlink('target.txt', join(f.root, 'ok-link'));
    expect(await fsp.readlink(join(f.root, 'ok-link'))).toBe('target.txt');
    expect(await codeOf(f.ws.symlink(f.outside, join(f.root, 'bad-link')))).toBe(
      'guardrail.outside_scope',
    );
  });

  it('L08 AC 9: moveToTrash moves to the run trash; it is kept 7 days, then purged', async () => {
    const f = fixture();
    await fsp.mkdir(join(f.root, 'dir'));
    await fsp.writeFile(join(f.root, 'dir', 'x'), 'X');
    const { trashPath, count } = await f.ws.moveToTrash(join(f.root, 'dir'), 'run_A');
    expect(count).toBe(2);
    expect(trashPath.startsWith(join(f.trashDir, 'run_A'))).toBe(true);
    expect(await fsp.readFile(join(trashPath, 'x'), 'utf8')).toBe('X');
    expect(await f.ws.lstat(join(f.root, 'dir'))).toBeNull();
    expect(await purgeTrash(f.trashDir, f.clock.now() + 7 * DAY - 1, 7)).toBe(0);
    expect(await fsp.readFile(join(trashPath, 'x'), 'utf8')).toBe('X');
    expect(await purgeTrash(f.trashDir, f.clock.now() + 7 * DAY + 1, 7)).toBe(1);
    expect(await codeOf(fsp.access(trashPath))).not.toBe('ok');
  });

  it('search finds content with line numbers and names by glob, honouring .gitignore', async () => {
    const f = fixture();
    await fsp.mkdir(join(f.root, 'src'));
    await fsp.writeFile(join(f.root, 'src', 'a.ts'), 'one\nNeedle here\nthree\n');
    await fsp.writeFile(join(f.root, 'src', 'b.md'), 'no match\n');
    await fsp.writeFile(join(f.root, '.gitignore'), 'ignored.ts\n');
    await fsp.writeFile(join(f.root, 'ignored.ts'), 'needle\n');
    const base = { root: f.root, caseSensitive: false, contextLines: 0, maxResults: 50 };
    const content = await collect(f.ws.search({ ...base, pattern: 'needle', mode: 'content' }));
    expect(content).toEqual([{ path: 'src/a.ts', line: 2, text: 'Needle here' }]);
    const names = await collect(f.ws.search({ ...base, pattern: '*.ts', mode: 'names' }));
    expect(names.map((m) => m.path)).toEqual(['src/a.ts']);
    expect(
      await codeOf(
        collect(f.ws.search({ ...base, root: f.outside, pattern: 'x', mode: 'content' })),
      ),
    ).toBe('guardrail.outside_scope');
  });

  it('exec passes stdin; abort kills the group with SIGTERM, then SIGKILL after the grace', async () => {
    const f = fixture();
    const controller = new AbortController();
    const handle = await f.ws.exec('cat', [], {
      cwd: f.root,
      env: { PATH: '/usr/bin' },
      timeoutMs: 0,
      signal: controller.signal,
      stdin: new TextEncoder().encode('in'),
    });
    const child = f.children.at(-1);
    expect(child?.request.command).toBe('cat');
    expect(new TextDecoder().decode(child?.stdin[0])).toBe('in');
    expect(child?.stdinEnded).toBe(true);
    controller.abort();
    expect(child?.signals).toEqual(['SIGTERM']);
    f.clock.advance(5_000);
    expect(child?.signals).toEqual(['SIGTERM', 'SIGKILL']);
    expect((await handle.exited).signal).toBe('SIGKILL');
  });

  it('spawn with a pty passes the terminal size; streaming is accepted and changes nothing', async () => {
    const f = fixture();
    const handle = await f.ws.spawn(['sh', '-c', 'true'], {
      cwd: f.root,
      env: {},
      timeoutMs: 0,
      signal: new AbortController().signal,
      pty: { cols: 120, rows: 40, term: 'xterm-256color' },
      streaming: true,
    });
    expect(f.children.at(-1)?.request).toMatchObject({ pty: { cols: 120, rows: 40 } });
    f.children.at(-1)?.exit(0);
    expect((await handle.exited).exitCode).toBe(0);
  });

  it('watch is native with a null interval on a local target', async () => {
    const f = fixture();
    const native = f.ws.watch(f.root, { recursive: true, ignore: [] }, () => undefined);
    expect(native.mode).toBe('native');
    expect(native.pollIntervalMs).toBeNull();
    native[Symbol.dispose]();
  });

  it('watch reports a change under the root', async () => {
    const f = fixture();
    const events: WatchEvent[] = [];
    const handle = f.ws.watch(f.root, { recursive: true, ignore: [] }, (e) => events.push(e));
    try {
      await fsp.writeFile(join(f.root, 'w.txt'), 'w');
      f.clock.advance(WATCH_STARTUP_MS);
      await vi.waitFor(() => expect(events.length).toBeGreaterThan(0), { timeout: 2_000 });
      expect(events.some((event) => event.path === 'w.txt' || event.path === null)).toBe(true);
    } finally {
      handle[Symbol.dispose]();
    }
  });

  it('listeningSockets maps listeners to a process and its descendants', async (ctx) => {
    const f = fixture();
    if (!f.procRoot || !f.ws.capabilities.listeningPorts) ctx.skip();
    expect(await f.ws.listeningSockets([100])).toEqual([
      { inode: '777', pid: 101, port: 5173, address: '127.0.0.1' },
    ]);
    expect(await f.ws.listListeningPorts([100])).toEqual([5173]);
    expect(await f.ws.listListeningPorts([999])).toEqual([]);
    expect(await f.ws.forward(5173)).toMatchObject({ localPort: 5173 });
  });
}
