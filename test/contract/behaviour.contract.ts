import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CreationForm } from '@koda/contracts/entities/agent';
import type { KodaClient } from '@koda/contracts/rpc';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { drivenAgent } from './seed';
import { LEGS, type ContractBackend } from './transport';

const list = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'behaviour.list.json'), 'utf8'),
) as { commands: string[] };

const KEY = '01JM0CK0000000000000000099';

async function head(client: KodaClient): Promise<number> {
  const hello = await client.system.hello({
    contractVersion: CONTRACT_VERSION,
    client: { kind: 'dev', version: '1' },
  });
  return hello.changeSeqHead;
}

/** Feed items `(topic, entityId)` written after `after`, read until the head. */
async function feedSince(client: KodaClient, after: number): Promise<[string, string | null][]> {
  const end = await head(client);
  const out: [string, string | null][] = [];
  if (end <= after) return out;
  const feed = await client.feed.changes({ after, streamId: `behaviour-${after}-${end}` });
  for (let cursor = after; cursor < end;) {
    const next = await feed.next();
    if (next.done || next.value.type !== 'items') break;
    for (const item of next.value.items) out.push([item.topic, item.entityId]);
    cursor = next.value.cursor;
  }
  await feed.return(undefined);
  return out;
}

/** The identity step of a creation form (L10 §3.1); only `name` matters to the scenario. */
const identityForm = {
  templateId: null,
  name: '',
  role: 'Reviewer',
  description: '',
  mascot: { seed: 'behaviour', shape: 'cloud', hue: 'iris', accessory: 'none' },
  providerId: '',
  modelId: '',
  effort: 'medium',
  instructions: '',
  tools: [],
  skills: [],
  disabledSkills: [],
  knowledge: [],
} satisfies CreationForm;

async function dmOf(client: KodaClient) {
  const agent = await drivenAgent(client);
  const result = await client.conversations.create({ kind: 'dm', agentIds: [agent.id] });
  return result.value;
}

/** One scripted state-machine path per command (L28 §5.4 behaviour cases). */
const SCENARIOS: Record<string, (client: KodaClient) => Promise<void>> = {
  'settings.set': async (client) => {
    const before = await head(client);
    await client.settings.set({ key: 'density', value: 'compact' });
    expect((await client.settings.all({})).device['density']).toBe('compact');
    expect(await feedSince(client, before)).toEqual([['settings', 'density']]);
  },
  'agents.update': async (client) => {
    const agent = await drivenAgent(client);
    const before = await head(client);
    const { value } = await client.agents.update({
      id: agent.id,
      rev: agent.rev,
      patch: { description: 'Behaviour' },
    });
    expect(value.rev).toBe(agent.rev + 1);
    expect(value.description).toBe('Behaviour');
    expect(await feedSince(client, before)).toEqual([['agents', agent.id]]);
  },
  'conversations.update': async (client) => {
    const dm = await dmOf(client);
    const { value } = await client.conversations.update({ id: dm.id, pinned: true, muted: true });
    expect([value.pinned, value.muted]).toEqual([true, true]);
    expect(value.rev).toBeGreaterThan(dm.rev);
  },
  'conversations.markRead': async (client) => {
    const dm = await dmOf(client);
    expect((await client.conversations.markUnread({ id: dm.id })).value.unread).toBeGreaterThan(0);
    expect((await client.conversations.markRead({ id: dm.id })).value.unread).toBe(0);
  },
  'agents.pause': async (client) => {
    const agent = await drivenAgent(client);
    expect((await client.agents.pause({ id: agent.id })).value.state).toBe('paused');
    await expect(client.agents.pause({ id: agent.id })).rejects.toMatchObject({
      code: 'agent.invalid_transition',
    });
  },
  'agents.resume': async (client) => {
    const agent = await drivenAgent(client);
    await client.agents.pause({ id: agent.id });
    expect((await client.agents.resume({ id: agent.id })).value.state).toBe('active');
  },
  'agents.archive': async (client) => {
    const agent = await drivenAgent(client);
    expect((await client.agents.archive({ id: agent.id })).value.state).toBe('archived');
    const archived = await client.agents.list({ state: 'archived' });
    expect(archived.items.map((row) => row.id)).toContain(agent.id);
    // An archived agent still holds its name, case- and accent-insensitively (L10 §5.1).
    const { errors } = await client.agents.validate({
      step: 'identity',
      form: { ...identityForm, name: agent.name.toUpperCase() },
    });
    expect(errors.name).toBe('nameTaken');
    expect((await client.agents.unarchive({ id: agent.id })).value.state).toBe('active');
  },
  'conversations.archive': async (client) => {
    const dm = await dmOf(client);
    const archived = (await client.conversations.archive({ id: dm.id })).value;
    expect(archived.status).toBe('archived');
    expect(archived.archivedAt).not.toBeNull();
    const reopened = (await client.conversations.reopen({ id: dm.id })).value;
    expect([reopened.status, reopened.archivedAt]).toEqual(['active', null]);
  },
  'profile.update': async (client) => {
    const { value } = await client.profile.update({ name: 'Ana Lima' });
    expect([value.name, value.initials]).toEqual(['Ana Lima', 'AL']);
    await expect(client.profile.update({ name: '  ' })).rejects.toMatchObject({
      code: 'profile.invalid_name',
    });
  },
  'onboarding.complete': async (client) => {
    const first = await client.onboarding.complete({ skipped: true, idempotencyKey: KEY });
    const again = await client.onboarding.complete({ skipped: true, idempotencyKey: KEY });
    expect(again).toEqual(first);
    expect((await client.onboarding.status({})).firstRun).toBe(false);
  },
};

describe('behaviour list (L28 §5.4)', () => {
  it('names ten commands, each with a scripted scenario', () => {
    expect(list.commands).toHaveLength(10);
    for (const command of list.commands) expect(SCENARIOS[command], command).toBeDefined();
  });
});

for (const leg of LEGS) {
  describe.skipIf(!leg.enabled)(`behaviour cases on the ${leg.name} Core`, () => {
    let backend: ContractBackend | undefined;
    const ready = (): ContractBackend => {
      if (!backend) throw new Error(`the ${leg.name} backend did not start`);
      return backend;
    };
    beforeEach(async () => {
      backend = await leg.factory('team');
    }, 30_000);
    afterEach(async () => {
      // A factory that failed has already stopped its Core.
      await backend?.close();
      backend = undefined;
    });

    it('a first start reports coreEpoch 1 (L01 §3.1), as the desktop Core does', async () => {
      const hello = await ready().client.system.hello({
        contractVersion: CONTRACT_VERSION,
        client: { kind: 'dev', version: '1' },
      });
      expect(hello.coreEpoch).toBe(1);
    });

    for (const command of list.commands) {
      it(`L30 AC 2: ${command}`, async () => {
        const scenario = SCENARIOS[command];
        if (!scenario) throw new Error(`no scenario for ${command}`);
        await scenario(ready().client);
      });
    }
  });
}
