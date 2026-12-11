import { afterEach, describe, expect, it } from 'vitest';
import { toKodaError, type KodaError } from '@koda/contracts/errors';
import type { DeviceScope } from '@koda/contracts/procedure-meta';
import type { Principal } from '@koda/contracts/principal';
import { createInProcessClient } from './client';
import type { RpcGuards } from './ports';
import { openTestCore } from './testing';

let t: ReturnType<typeof openTestCore> | undefined;
afterEach(() => t?.close());

const DEVICE: Principal = 'device:dev_01JF0000000000000000000000';
const HOST: Principal = 'host:hst_01JF0000000000000000000000';
const AGENT_ID = 'agt_01JF0000000000000000000000';

function client(principal: Principal, scopes: DeviceScope[] = [], guards: Partial<RpcGuards> = {}) {
  t = openTestCore({}, undefined, { guards: { scopes: { scopesOf: () => scopes }, ...guards } });
  return createInProcessClient(t.core, principal);
}

/** The error of a call. A stub that was reached answers `rpc.not_found`: the guards let it in. */
async function outcome(call: Promise<unknown>): Promise<KodaError | 'ok'> {
  try {
    await call;
    return 'ok';
  } catch (error) {
    return toKodaError(error);
  }
}

async function code(call: Promise<unknown>): Promise<string> {
  const result = await outcome(call);
  return result === 'ok' ? 'ok' : result.code;
}

describe('stub routes', () => {
  it('answer rpc.not_found for every procedure whose module has not landed', async () => {
    const local = client('local-desktop');
    expect(await code(local.conversations.list({}))).toBe('rpc.not_found');
    expect(await code(local.vault.status({}))).toBe('rpc.not_found');
    expect(await code(local.settings.all({}))).toBe('rpc.not_found');
    expect(await code(local.storage.stats({}))).toBe('rpc.not_found');
    expect(await code(local.inbox.counts({}))).toBe('rpc.not_found');
    expect(await code(local.system.health({}))).toBe('rpc.not_found');
  });
});

describe('principals (L01 §5.9)', () => {
  it('refuses a remote principal the static scope does not cover', async () => {
    const none = client(DEVICE);
    const error = await outcome(none.system.ping({}));
    expect(error).toMatchObject({
      code: 'rpc.forbidden',
      messageRef: { params: { reason: 'scope' } },
    });
    t?.close();
    expect(await code(client(DEVICE, ['read']).system.ping({}))).toBe('ok');
  });

  it('refuses local-only procedures to devices and hosts with reason local_only', async () => {
    const device = client(DEVICE, ['read', 'manage']);
    expect(await outcome(device.agents.delete({ id: AGENT_ID, confirmName: 'Ada' }))).toMatchObject(
      { code: 'rpc.forbidden', messageRef: { params: { reason: 'local_only' } } },
    );
    t?.close();
    expect(await code(client(HOST, ['read']).system.info({}))).toBe('rpc.forbidden');
  });

  it('refuses remote-with-approval procedures while no approval flow exists', async () => {
    const device = client(DEVICE, ['read', 'manage']);
    const error = await outcome(device.agents.duplicate({ id: AGENT_ID }));
    expect(error).toMatchObject({
      code: 'rpc.forbidden',
      messageRef: { params: { reason: 'approval' } },
    });
  });

  it("lets main's system client call only feed.changes and settings.all", async () => {
    const system = client('system');
    expect(await code(system.settings.all({}))).toBe('rpc.not_found');
    expect(await code(system.system.info({}))).toBe('rpc.forbidden');
    expect(await code(system.system.ping({}))).toBe('rpc.forbidden');
  });

  it('refuses pairing, webhook and agent principals outside their procedures', async () => {
    for (const principal of ['pairing', 'webhook:aut_1', 'agent:agt_1'] as const) {
      const error = await outcome(client(principal, ['read']).system.ping({}));
      expect(error, principal).toMatchObject({
        code: 'rpc.forbidden',
        messageRef: { params: { reason: 'principal' } },
      });
      t?.close();
    }
    t = undefined;
  });
});

describe('scopeFor and accessFor on parsed input (L01 §3.2, L26 §5.1)', () => {
  it('lets a device write its own device keys with read', async () => {
    const device = client(DEVICE, ['read']);
    expect(await code(device.settings.set({ key: 'theme', value: 'dark' }))).toBe('rpc.not_found');
  });

  it('asks manage for workspace keys (scopeFor)', async () => {
    const device = client(DEVICE, ['read']);
    const error = await outcome(device.settings.set({ key: 'timezone', value: 'UTC' }));
    expect(error).toMatchObject({
      code: 'rpc.forbidden',
      messageRef: { params: { reason: 'scope' } },
    });
    t?.close();
    const manager = client(DEVICE, ['read', 'manage']);
    expect(await code(manager.settings.set({ key: 'timezone', value: 'UTC' }))).toBe(
      'rpc.not_found',
    );
  });

  it('refuses policy-L keys to any device (accessFor → local-only)', async () => {
    const device = client(DEVICE, ['read', 'manage']);
    const error = await outcome(device.settings.set({ key: 'launchAtLogin', value: true }));
    expect(error).toMatchObject({
      code: 'rpc.forbidden',
      messageRef: { params: { reason: 'local_only' } },
    });
    t?.close();
    expect(
      await code(client('local-desktop').settings.set({ key: 'launchAtLogin', value: true })),
    ).toBe('rpc.not_found');
  });

  it("passes the owner's stored row to accessFor and fails closed without one", async () => {
    const loads: string[] = [];
    const device = client(DEVICE, ['read', 'manage'], {
      accessLoader: {
        load(path) {
          loads.push(path);
          return Promise.resolve(undefined);
        },
      },
    });
    expect(await code(device.agents.update({ id: AGENT_ID, rev: 1, patch: { name: 'Ada' } }))).toBe(
      'rpc.forbidden',
    );
    expect(loads).toEqual(['agents.update']);
  });

  it('parses input before accessFor: bad input is rpc.invalid_input, not forbidden', async () => {
    const device = client(DEVICE, ['read', 'manage']);
    expect(await code(device.settings.set({ key: '', value: 1 }))).toBe('rpc.invalid_input');
  });
});

describe('maxInputBytes (L01 §3.2)', () => {
  it('refuses inputs above the procedure limit before parsing', async () => {
    const local = client('local-desktop');
    const error = await outcome(local.streams.cancel({ streamId: 'x'.repeat(5_000) }));
    expect(error).toMatchObject({
      code: 'rpc.payload_too_large',
      messageRef: { params: { maxBytes: 4_096 } },
    });
  });
});
