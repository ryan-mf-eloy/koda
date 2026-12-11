import { afterEach, describe, expect, it } from 'vitest';
import { toKodaError } from '@koda/contracts/errors';
import type { DeviceScope } from '@koda/contracts/procedure-meta';
import type { Principal } from '@koda/contracts/principal';
import type { CreationForm } from '@koda/contracts/entities/agent';
import { tempDir } from '../../kernel/testing';
import { createInProcessClient } from '../client';
import { fakeHostBridge, fakeOsUser, openTestCore, type TestCoreOptions } from '../testing';

/** `agents.*` through the composed Core: routes, interceptor, access checks, boot sidebar. */

const DEVICE: Principal = 'device:dev_01JF0000000000000000000000';

function validForm(): CreationForm {
  return {
    templateId: null,
    name: 'Rune',
    role: 'Engineer',
    description: '',
    mascot: { seed: 'rune', shape: 'circle', hue: 'moss', accessory: 'none' },
    providerId: 'prv_01JF0000000000000000000000',
    modelId: 'model-a',
    effort: 'medium',
    instructions: 'You write small, well-tested changes.',
    tools: [],
    skills: [],
    disabledSkills: [],
    knowledge: [],
  };
}

let t: ReturnType<typeof openTestCore> | undefined;
let home: ReturnType<typeof tempDir> | undefined;
afterEach(() => {
  t?.close();
  home?.cleanup();
});

function core(scopes: DeviceScope[] = [], ports: TestCoreOptions['ports'] = {}) {
  home = tempDir('koda-agents-home-');
  t = openTestCore({}, undefined, {
    ports: { osUser: fakeOsUser({ homeDir: home.path }), ...ports },
    guards: { scopes: { scopesOf: () => scopes } },
  });
  return {
    local: createInProcessClient(t.core),
    device: createInProcessClient(t.core, DEVICE),
  };
}

async function failure(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    return toKodaError(error);
  }
  throw new Error('expected a failure');
}

describe('agents over RPC', () => {
  it('creates, lists, gets and feeds the boot sidebar', async () => {
    const { local } = core();
    const created = await local.agents.create({ form: validForm() });
    expect(created.changeSeq).toBeGreaterThan(0);
    const page = await local.agents.list({});
    expect(page.items.map((a) => a.name)).toEqual(['Rune']);
    await expect(local.agents.get({ id: created.value.id })).resolves.toMatchObject({
      instructionsVersion: 1,
    });
    const boot = await local.system.boot({});
    expect(boot.sidebar.agents.items).toHaveLength(1);
    expect(boot.hello.capabilities).toContain('agents.create@0.2');
  });

  it('answers agent.not_found for an unknown id', async () => {
    const { local } = core();
    const error = await failure(local.agents.get({ id: 'agt_01JF0000000000000000000000' }));
    expect(error.code).toBe('agent.not_found');
  });

  it('L10 AC 10: agents.delete from a device principal is refused (local-only)', async () => {
    const { local, device } = core(['read', 'manage']);
    const { value } = await local.agents.create({ form: validForm() });
    const error = await failure(device.agents.delete({ id: value.id, confirmName: 'Rune' }));
    expect(error).toMatchObject({
      code: 'rpc.forbidden',
      messageRef: { params: { reason: 'local_only' } },
    });
    expect((await failure(local.agents.delete({ id: value.id, confirmName: 'x' }))).code).toBe(
      'agent.confirm_mismatch',
    );
  });

  it('L10 AC 23: a widening agents.update from a device is rpc.forbidden through accessFor; narrowing passes', async () => {
    const { local, device } = core(['read', 'manage']);
    const { value } = await local.agents.create({ form: validForm() });
    const widen = await failure(
      device.agents.update({ id: value.id, rev: 1, patch: { permissions: { mode: 'auto-edit' } } }),
    );
    expect(widen).toMatchObject({
      code: 'rpc.forbidden',
      messageRef: { params: { reason: 'local_only' } },
    });
    const narrowed = await device.agents.update({
      id: value.id,
      rev: 1,
      patch: { permissions: { mode: 'plan' } },
    });
    expect(narrowed.value.permissions.mode).toBe('plan');
    // Limits need a remote_call approval, which does not exist before L09 (M3).
    const limits = await failure(
      device.agents.update({ id: value.id, rev: 2, patch: { limits: { taskLimit: 3 } } }),
    );
    expect(limits.messageRef.params).toEqual({ reason: 'approval' });
  });

  it('L10 AC 31: a device patch that changes the model needs approval until L04 can tell a crossing', async () => {
    const { local, device } = core(['read', 'manage']);
    const { value } = await local.agents.create({ form: validForm() });
    for (const patch of [
      { modelId: 'model-b' },
      { providerId: 'prv_01JF0000000000000000000001' },
      { credentialId: 'crd_01JF0000000000000000000000' },
    ]) {
      const error = await failure(device.agents.update({ id: value.id, rev: 1, patch }));
      expect(error, JSON.stringify(patch)).toMatchObject({
        code: 'rpc.forbidden',
        messageRef: { params: { reason: 'approval' } },
      });
    }
    // The same model is no change at all.
    const same = await device.agents.update({
      id: value.id,
      rev: 1,
      patch: { modelId: 'model-a' },
    });
    expect(same.value.rev).toBe(2);
  });

  it('L01 §5.3: an interrupted delete cascade is not resumed in safe mode, and is after a normal start', async () => {
    const data = tempDir('koda-agents-data-');
    home = tempDir('koda-agents-home-');
    const ports = { osUser: fakeOsUser({ homeDir: home.path }) };
    const reopen = (safeMode: boolean, clockStart: number) => {
      const opened = openTestCore({ safeMode }, data.path, { ports, clockStart });
      t = opened;
      return opened;
    };
    try {
      const first = reopen(false, Date.UTC(2026, 0, 1));
      const { value } = await createInProcessClient(first.core).agents.create({
        form: validForm(),
      });
      first.core.db.write((tx) =>
        tx.conn.prepare("update agents set state = 'deleting' where id = ?").run(value.id),
      );
      first.close();
      const safe = reopen(true, Date.UTC(2026, 0, 2));
      const stateIn = (core: typeof safe) => () =>
        core.core.db.conn.prepare('select state from agents where id = ?').pluck().get(value.id);
      // Let any boot recovery run to completion before looking.
      for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
      expect(stateIn(safe)()).toBe('deleting');
      safe.close();
      const normal = reopen(false, Date.UTC(2026, 0, 3));
      await expect.poll(stateIn(normal)).toBeUndefined();
    } finally {
      t?.close();
      t = undefined;
      data.cleanup();
    }
  });

  it('onboarding.createTeam requires its idempotencyKey; onboarding.* is local-only', async () => {
    const { local, device } = core(['read', 'manage']);
    const missing = await failure(
      local.onboarding.createTeam({
        starters: [{ id: 'lead', name: 'Nova', role: 'Lead' }],
      } as never),
    );
    expect(missing.code).toBe('rpc.invalid_input');
    expect((await failure(device.onboarding.starterTeam({}))).code).toBe('rpc.forbidden');
    const team = await local.onboarding.createTeam({
      starters: [{ id: 'lead', name: 'Nova', role: 'Lead' }],
      idempotencyKey: '01JF0000000000000000000AAB',
    });
    expect(team.value[0]).toMatchObject({ name: 'Nova', modelStatus: 'missing' });
  });

  it('seeds the starter team in the pinned first-run agent language when no agentLocale row exists', async () => {
    const hostBridge = fakeHostBridge({
      'os.environment': () => ({ systemLanguages: ['pt-BR'], reducedMotion: false }),
    });
    const { local } = core([], { hostBridge });
    expect((await local.settings.all({})).workspace.agentLocale).toBe('pt-BR');
    const team = await local.onboarding.createTeam({
      starters: [{ id: 'lead', name: 'Nova', role: 'Lead' }],
      idempotencyKey: '01JF0000000000000000000AAC',
    });
    expect(team.value[0]?.description).toMatch(/^Planeja o trabalho/);
  });
});
