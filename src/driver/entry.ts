import { setImmediate as nextTurn, setTimeout as sleep } from 'node:timers/promises';
import type { InputBackend } from '@koda/contracts/computer-driver';
import { DriverRefusal, type Device } from './device';
import { createDriver } from './driver';
import { robotDevice } from './robot';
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

async function open(backend: InputBackend): Promise<Device> {
  if (backend !== 'robotjs') throw new DriverRefusal('computer.unsupported');
  const { default: robot } = await import('robotjs');
  if (process.platform !== 'linux') return robotDevice(robot, process.platform);
  let typist: ReturnType<typeof openTypist> | undefined;
  let ahead = '';
  return robotDevice(robot, process.platform, {
    expect: (text) => void (ahead = text),
    async type(character) {
      // An answer of the system: the events of the other connection are through.
      robot.getMousePos();
      typist ??= openTypist(process.env, wait);
      try {
        const ready = await typist;
        if (ahead) ready.expect(ahead);
        ahead = '';
        await ready.type(character);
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
  now: () => Date.now(),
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
