import { randomUUID } from 'node:crypto';
import { setImmediate as nextTurn, setTimeout as sleep } from 'node:timers/promises';
import type { InputBackend } from '@koda/contracts/computer-driver';
import { DriverRefusal, type Device } from './device';
import { createDriver, type Opened } from './driver';
import { robotDevice } from './robot';
import { isWayland } from './system';
import { openUinput } from './uinput/open';
import { hasPortal, openPortal } from './wayland/open';
import { openTypist } from './x11/open';

/**
 * The entry of the computer driver, an Electron `utilityProcess` that main starts and kills
 * (L23 §5.4, ADR 0192). It prints nothing: a line could hold what was typed.
 */

interface Port {
  on(event: 'message', listener: (event: { data: unknown }) => void): void;
  on(event: 'close', listener: () => void): void;
  postMessage(message: unknown): void;
  start(): void;
}
interface ParentPort {
  on(event: 'message', listener: (event: { data: unknown; ports: Port[] }) => void): void;
  postMessage(message: unknown): void;
}

const wait = async (ms: number) => void (await sleep(ms));

const wayland = isWayland(process.platform, process.env);

async function open(backend: InputBackend, restoreToken?: string): Promise<Opened | null> {
  if (wayland && backend === 'wayland-portal')
    return openPortal(process.env, {
      restoreToken,
      random: () => `koda_${randomUUID().replaceAll('-', '')}`,
      // The person took the screen back, or the compositor ended. Main and the Core see the exit.
      onLost: () => process.exit(0),
    });
  if (wayland && backend === 'uinput') return openUinput(process.env);
  // The X server beside a compositor would take the input and pass it to few programs.
  if (wayland || backend !== 'robotjs') throw new DriverRefusal('computer.unsupported');
  return { device: await openRobot() };
}

async function openRobot(): Promise<Device> {
  const { default: robot } = await import('robotjs');
  if (process.platform !== 'linux') return robotDevice(robot, process.platform);
  let typist: ReturnType<typeof openTypist> | undefined;
  let ahead = '';
  return robotDevice(robot, process.platform, {
    expect: (text) => void (ahead = text),
    async type(character, stopped) {
      // An answer of the system: the events of the other connection are through.
      robot.getMousePos();
      typist ??= openTypist(process.env, wait);
      try {
        const ready = await typist;
        if (ahead) ready.expect(ahead);
        ahead = '';
        await ready.type(character, stopped);
      } catch (error) {
        typist = undefined;
        throw error;
      }
    },
  });
}

const parent = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!parent) process.exit(2);

process.on('uncaughtException', () => process.exit(1));
process.on('unhandledRejection', () => process.exit(1));

const driver = createDriver({
  open,
  ...(wayland ? { wayland: { works: () => hasPortal(process.env) } } : {}),
  now: () => Date.now(),
  monotonic: () => Math.floor(performance.now()),
  platform: process.platform,
  wait,
  yield: async () => void (await nextTurn()),
  toMain: (message) => parent.postMessage(message),
});

parent.on('message', ({ data, ports }) => {
  const [port] = ports;
  if (port) {
    port.on('message', (event) =>
      driver.fromCore(event.data, { post: (reply) => port.postMessage(reply) }),
    );
    port.on('close', () => driver.coreGone());
    port.start();
  }
  driver.fromMain(data);
});
