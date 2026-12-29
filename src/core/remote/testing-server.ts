import { randomBytes } from 'node:crypto';
import { connect as dial, createServer, type Socket } from 'node:net';
import { WebSocket } from 'ws';
import { Initiator, type KeyPair, type Transport } from '@koda/noise';
import type { Principal } from '@koda/contracts/principal';
import { createEventStore, type ChangeFeed, type Db } from '../db';
import { createDomainBus, type FakeClock, type IdGenerator, type Logger } from '../kernel';
import { prologueOf } from './greeting';
import type { DeviceParticipant, RemoteSecrets, RpcSocket, TailnetFront } from './ports';
import { createRemote } from './service';
import type { RemoteValues } from './settings';

/** Remote access with real sockets on this machine, and the phone on the other side. */

export interface ServerKernel {
  db: Db;
  feed: ChangeFeed;
  clock: FakeClock;
  ids: IdGenerator;
  logger: Logger;
}
export const random = (size: number) => Uint8Array.from(randomBytes(size));

export function freePort(): Promise<number> {
  const probe = createServer();
  return new Promise((resolve) => {
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });
}
export function memorySecrets(): RemoteSecrets & {
  stored: Map<string, string>;
  lock(on: boolean): void;
} {
  const stored = new Map<string, string>();
  let locked = false;
  return {
    stored,
    lock: (on) => void (locked = on),
    unlocked: () => !locked,
    onUnlocked: () => () => undefined,
    read: (name) => stored.get(name),
    write(name, value) {
      stored.set(name, value);
      return Promise.resolve(
        `secret://test/${name}` as Awaited<ReturnType<RemoteSecrets['write']>>,
      );
    },
  };
}
export const OFF: Omit<RemoteValues, 'port'> = {
  enabled: false,
  reach: 'local',
  publicOrigin: null,
  tunnelClientHeader: null,
  relayUrl: null,
  keepAwake: false,
  deviceLifetimeDays: 30,
};
/** What a test asked the system to listen on. The address is changed to one of this machine. */
export const onLoopback = (asked: string[]) => (address: string) => {
  asked.push(address);
  return address.includes(':') ? '::1' : '127.0.0.1';
};

export async function serverRig(
  t: ServerKernel,
  options: {
    values?: Partial<RemoteValues>;
    participants?: DeviceParticipant[];
    tailnet?: TailnetFront;
    hostname?: () => string;
  } = {},
) {
  const port = await freePort();
  const values: RemoteValues = { ...OFF, port, ...options.values };
  const secrets = memorySecrets();
  const asked: string[] = [];
  const clients: { principal: Principal; clientId: string; socket: RpcSocket; ended: boolean }[] =
    [];
  const remote = createRemote({
    ...t,
    events: createEventStore(t),
    domainBus: createDomainBus(),
    random,
    secrets,
    hostname: options.hostname ?? (() => 'Desk.example'),
    shell: {
      file: (path) =>
        path === '/' || path === '/pair'
          ? { bytes: Buffer.from('<!doctype html>'), type: 'text/html; charset=utf-8' }
          : undefined,
    },
    settings: {
      read: () => ({ ...values }),
      write(change) {
        Object.assign(values, change);
        return Promise.resolve();
      },
    },
    // Says back what a client says. The real API is behind the composed tests.
    rpc: {
      attach(socket, { principal, clientId }) {
        const client = { principal, clientId, socket, ended: false };
        clients.push(client);
        socket.addEventListener('message', ({ data }) => socket.send(data as Uint8Array));
        socket.once('close', () => void (client.ended = true));
      },
    },
    hello: { coreBuildId: 'build-1', contractVersion: '0.11.0' },
    participants: options.participants ?? [],
    ...(options.tailnet ? { tailnet: options.tailnet } : {}),
    bindTo: onLoopback(asked),
    aliveMs: 10 ** 9,
  });
  return { remote, values, port, secrets, asked, clients };
}

export interface Ended {
  code: number;
  reason: string;
}
export interface Phone {
  readonly ws: WebSocket;
  readonly ended: Promise<Ended>;
  readonly transport: Transport;
  readonly hello: unknown;
  say(text: string): void;
  hear(): Promise<string>;
  close(): void;
}
export interface PhoneOptions {
  port: number;
  origin: string;
  key: KeyPair;
  coreKey: Uint8Array;
  /** `wss` when the origin says so. The name of the certificate is not checked by this client. */
  headers?: Record<string, string>;
}

export function openSocket(options: Omit<PhoneOptions, 'key' | 'coreKey'>) {
  const url = new URL(options.origin);
  const scheme = url.protocol === 'https:' && url.hostname.endsWith('.local') ? 'wss' : 'ws';
  const ws = new WebSocket(`${scheme}://127.0.0.1:${options.port.toString()}/rpc`, {
    origin: options.origin,
    headers: { Host: url.host, ...options.headers },
    rejectUnauthorized: false,
    perMessageDeflate: false,
  });
  const ended = new Promise<Ended>((resolve) => {
    ws.on('error', (error) => resolve({ code: 0, reason: error.message }));
    ws.on('close', (code, reason) => resolve({ code, reason: reason.toString() }));
  });
  const opened = new Promise<boolean>((resolve) => {
    ws.once('open', () => resolve(true));
    void ended.then(() => resolve(false));
  });
  const messages: Buffer[] = [];
  const waiting: ((message: Buffer | undefined) => void)[] = [];
  ws.on('message', (data: Buffer) => {
    const next = waiting.shift();
    if (next) next(data);
    else messages.push(data);
  });
  void ended.then(() => waiting.splice(0).forEach((next) => next(undefined)));
  const message = () =>
    new Promise<Buffer | undefined>((resolve) => {
      const first = messages.shift();
      if (first) resolve(first);
      else if (ws.readyState >= WebSocket.CLOSING) resolve(undefined);
      else waiting.push(resolve);
    });
  return { ws, ended, opened, message };
}

/** The phone up to the end of the handshake. What the Core refuses is in `ended`. */
export async function connect(options: PhoneOptions): Promise<Phone | Ended> {
  const { ws, ended, opened, message } = openSocket(options);
  if (!(await opened)) return ended;
  const initiator = new Initiator(
    { prologue: prologueOf(options.origin), staticKey: options.key, random },
    options.coreKey,
  );
  ws.send(initiator.write());
  const answer = await message();
  if (!answer) return ended;
  const { transport, payload } = initiator.read(answer);
  return {
    ws,
    ended,
    transport,
    hello: JSON.parse(Buffer.from(payload).toString('utf8')) as unknown,
    say(text) {
      for (const one of transport.send(Buffer.from(text, 'utf8'))) ws.send(one);
    },
    async hear() {
      for (;;) {
        const next = await message();
        if (!next) throw new Error('the connection ended');
        const text = transport.receive(next);
        if (text) return Buffer.from(text).toString('utf8');
      }
    },
    close: () => ws.close(),
  };
}
/** Fails the test when the Core refused the phone. */
export async function connected(options: PhoneOptions): Promise<Phone> {
  const phone = await connect(options);
  if ('code' in phone) throw new Error(`refused: ${phone.code.toString()} ${phone.reason}`);
  return phone;
}

/** One plain request, byte for byte, and all of the answer. */
export function ask(port: number, text: string): Promise<string> {
  return new Promise((resolve) => {
    const socket: Socket = dial(port, '127.0.0.1', () => socket.write(text));
    let answer = '';
    socket.on('data', (data) => (answer += data.toString('latin1')));
    socket.on('error', () => undefined);
    socket.on('close', () => resolve(answer));
  });
}
export const silent = (port: number): Promise<{ socket: Socket; closed: Promise<void> }> =>
  new Promise((resolve) => {
    const socket: Socket = dial(port, '127.0.0.1', () => resolve({ socket, closed }));
    socket.on('error', () => undefined);
    const closed = new Promise<void>((done) => socket.once('close', () => done()));
  });
/** Lets the sockets of this machine move. */
export const turns = async (count = 20): Promise<void> => {
  for (let i = 0; i < count; i += 1) await new Promise<void>((next) => setImmediate(next));
};
export async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 2_000 && !condition(); i += 1) await turns(1);
  if (!condition()) throw new Error('it did not happen');
}
