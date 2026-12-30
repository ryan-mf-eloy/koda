import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, onTestFinished } from 'vitest';
import type { FakeSshOptions } from '../../../../test/fake-ssh';
import type { Link } from '../../../../test/fake-ssh/link';
import { listenForDesktop, type LinkListener } from '../../host-side/link';
import { coreLinksOf } from '../compose';
import { fakeGitConfig, fakeOsUser, openTestCore } from '../testing';
import { desktopFixture, type DesktopOptions } from './m4-fixture';
import { hostsOf } from './m10-hosts-fixture';
import type { CoreOverrides, CorePorts } from './types';

/**
 * Two real Cores in one process (R4471): the desktop, and the one of an SSH host behind a real SSH
 * server and its own socket. Each has its database, its home folder and its clock.
 */

const VERSION = '9.9.9-test';
const TARGET = `${process.platform === 'darwin' ? 'darwin' : 'linux'}-${process.arch}`;
const SHA256 = createHash('sha256').update('the bundle of this version').digest('hex');
const root = resolve(import.meta.dirname, '../../../..');

/** The resources of an app that has a bundle for the host. No file of it is ever sent here. */
function resources(folder: string): string {
  const path = join(folder, 'resources');
  mkdirSync(path);
  for (const name of readdirSync(join(root, 'resources')))
    if (name !== 'build-manifest.json')
      symlinkSync(join(root, 'resources', name), join(path, name));
  const url = 'https://releases.koda.invalid/koda-core.tar.gz';
  const coreBundles = { [TARGET]: { url, size: 1, sha256: SHA256 } };
  writeFileSync(join(path, 'build-manifest.json'), JSON.stringify({ coreBundles }));
  return path;
}

/**
 * What the bundle has at \`bin/koda-core\`. The Core of the test runs in this process, so the
 * program asks the test for it, and answers as \`--detach\` does: when the Core listens.
 */
const PROGRAM = `#!/bin/sh
for last in "$@"; do case $before in --socket) socket=$last ;; esac; before=$last; done
printf '%s\\n' "$*" >> "$HOME/started"
[ ! -e "$HOME/broken" ] || exit 70
case "$*" in *--loopback*) port="\${socket%sock}port" ;; esac
listens() { if [ "$port" ]; then [ -s "$port" ]; else [ -S "$socket" ]; fi; }
until listens || [ -e "$HOME/over" ]; do sleep 0.05; done
`;

export interface HostCoreOptions {
  ports?: Partial<CorePorts>;
  overrides?: CoreOverrides;
}
type Options = DesktopOptions & {
  host?: (home: string) => HostCoreOptions;
  /** What the SSH server of the host allows. */
  server?: Partial<FakeSshOptions>;
};

export const twoCores =
  (start: Parameters<typeof desktopFixture>[0]) =>
  async ({ host: hostOptions, server, ...options }: Options = {}) => {
    const temp = realpathSync(mkdtempSync(join(tmpdir(), 'koda-pair-')));
    const home = join(temp, 'home');
    mkdirSync(home);
    onTestFinished(() => rmSync(temp, { recursive: true, force: true }));
    const resourcesDir = resources(temp);
    const t = await desktopFixture(start, undefined, undefined, undefined, () => ({
      resourcesDir,
      ...options,
    }))();
    const hosts = hostsOf(t);
    const fake = await hosts.server({ home, ...server });
    const id = await hosts.add('studio', fake);
    const { namespace } = t.db.prepare('select namespace from hosts where id = ?').get(id) as {
      namespace: string;
    };
    const space = join(home, '.koda/n', namespace);
    const bundle = join(home, '.koda/core', VERSION);
    for (const folder of [join(space, 'data'), join(space, 'run'), join(bundle, 'bin')])
      mkdirSync(folder, { recursive: true, mode: 0o700 });
    writeFileSync(join(bundle, 'bin/koda-core'), PROGRAM, { mode: 0o755 });
    writeFileSync(join(bundle, '.complete'), `${SHA256}\n`);

    // What the install leaves behind (L24b §5.13).
    const cores = coreLinksOf(t.core);
    writeFileSync(join(space, 'data/link.key'), cores.issueKey(id), { mode: 0o600 });
    t.db
      .prepare(
        `update hosts set mode = 'remote-core', core_state = 'installed', core_version = ?,
           keep_connected = 1 where id = ?`,
      )
      .run(VERSION, id);

    const socket = join(space, 'run/core.sock');
    let core: ReturnType<typeof openTestCore> | undefined;
    let listener: LinkListener | undefined;
    let over = false;
    async function run(): Promise<void> {
      const there = hostOptions?.(home) ?? {};
      const made = openTestCore(
        { hostNamespace: namespace, appVersion: VERSION },
        join(space, 'data'),
        {
          ...there.overrides,
          clockStart: (core ?? t).clock.now(),
          ports: {
            osUser: fakeOsUser({ homeDir: home }),
            gitConfig: fakeGitConfig(),
            ...there.ports,
          },
        },
      );
      made.core.markReady();
      const { hostSide } = made.core;
      if (!hostSide) throw new Error('not the Core of a host');
      core = made;
      listener = await listenForDesktop(
        { socket, loopback: starts().at(-1)?.includes('--loopback') === true, detach: false },
        { accept: (ws) => hostSide.accept(ws), logger: made.logger },
      );
      // The process of this file is the one of the test, which nobody should end by its number.
      writeFileSync(join(space, 'run/core.pid'), '0 0\n');
    }
    const starts = () =>
      existsSync(join(home, 'started'))
        ? readFileSync(join(home, 'started'), 'utf8').trim().split('\n')
        : [];
    const end = (how: 'close' | 'crash') => {
      listener?.close();
      core?.[how]();
      listener = undefined;
    };
    // The program above waits for the Core of the test.
    const watching = (async () => {
      let known = 0;
      while (!over) {
        const now = starts().length;
        if (now > known && !existsSync(join(home, 'broken'))) {
          // What stops a Core finds no process of its own here.
          if (listener) end('close');
          await run();
        }
        known = now;
        await sleep(20);
      }
    })();
    onTestFinished(async () => {
      over = true;
      appendFileSync(join(home, 'over'), '');
      await watching;
      if (listener) end('close');
    });

    const link = () => coreLinksOf(t.core).status(id);
    /** The clock of the desktop goes on while the test waits, in small steps. */
    const reaches = (wanted: string, step = 0) =>
      expect
        .poll(
          () => {
            t.clock.advance(step);
            return link().state;
          },
          { timeout: 4_000, interval: 25 },
        )
        .toBe(wanted);
    return {
      cores: () => coreLinksOf(t.core),
      ...{ t, hosts, id, namespace, home, space, socket, link, reaches, starts },
      server: fake as typeof fake & { link: Link },
      /** The newest Core of the host. */
      get host() {
        if (!core) throw new Error('the Core of the host was never started');
        return core;
      },
      /** The Core dies. The files that it would have removed are removed for it. */
      kill: () => end('crash'),
      /** Starting it fails from now on, or works again. */
      broken(on: boolean) {
        if (on) writeFileSync(join(home, 'broken'), '');
        else rmSync(join(home, 'broken'), { force: true });
      },
      trust: () => hosts.trust(id, fake),
    };
  };
export type TwoCores = Awaited<ReturnType<ReturnType<typeof twoCores>>>;
