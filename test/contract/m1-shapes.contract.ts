import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KodaClient } from '@koda/contracts/rpc';
import { meta } from '@koda/contracts/rpc';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { LEGS, loadMockCore, type ContractBackend } from './transport';

const KEY = '01JM0CK0000000000000000077';
const RUN_KEY = '01JM0CK0000000000000000078';
const UNKNOWN_AGENT = 'agt_01JM0CK00000000000000000ZZ';

interface Outcome {
  path: string;
  ok: boolean;
  code?: string;
}

/**
 * A representative sequence over every M1 procedure the mock implements (L28 §5.4 shape cases),
 * on a backend seeded with the starter team (`seed.ts`; `onboarding.starterTeam` and
 * `onboarding.createTeam` run there).
 * Each call goes through the validating client, so its input and output are parsed with the real
 * schemas; the outcomes (ok or error code) and the feed topics are compared across legs.
 */
async function script(client: KodaClient): Promise<{ outcomes: Outcome[]; topics: string[] }> {
  const outcomes: Outcome[] = [];
  const step = async <T>(path: string, run: () => Promise<T>): Promise<T | undefined> => {
    try {
      const value = await run();
      outcomes.push({ path, ok: true });
      return value;
    } catch (error) {
      outcomes.push({ path, ok: false, code: (error as { code?: string }).code ?? 'unknown' });
      return undefined;
    }
  };

  await step('system.ping', () => client.system.ping({ nonce: 'n' }));
  const hello = await step('system.hello', () =>
    client.system.hello({
      contractVersion: CONTRACT_VERSION,
      client: { kind: 'dev', version: '1' },
    }),
  );
  await step('system.boot', () => client.system.boot({}));
  await step('system.health', () => client.system.health({}));
  await step('system.activity', () => client.system.activity({}));
  await step('system.v1.version', () => client.system.v1.version({}));
  await step('system.v1.metrics', () => client.system.v1.metrics({}));
  await step('vault.status', () => client.vault.status({}));
  // A passphrase works on both legs whatever the host's key store (a headless Linux real Core has
  // none, so `safe-storage` would answer `vault.unavailable` there and succeed on the mock).
  await step('vault.setup', () =>
    client.vault.setup({ method: 'passphrase', passphrase: 'correct horse battery staple' }),
  );
  const head = hello?.changeSeqHead ?? 0;

  const all = await step('settings.all', () => client.settings.all({}));
  await step('settings.set', () => client.settings.set({ key: 'theme', value: 'light' }));
  await step('settings.set', () => client.settings.set({ key: 'no.such.key', value: 1 }));
  await step('settings.reset', () => client.settings.reset({ keys: ['theme'] }));
  await step('settings.importLegacy', () =>
    client.settings.importLegacy({ preferences: { theme: 'dark', density: 'compact' } }),
  );
  await step('settings.legacyReview', () => client.settings.legacyReview({}));
  await step('settings.dismissLegacyReview', () => client.settings.dismissLegacyReview({}));
  await step('settings.shortcuts', () => client.settings.shortcuts({}));
  await step('settings.setShortcut', () =>
    client.settings.setShortcut({ id: 'new-tab', keys: ['mod', 'J'] }),
  );
  await step('profile.get', () => client.profile.get({}));
  await step('profile.update', () => client.profile.update({ name: 'Ana Lima' }));
  await step('onboarding.status', () => client.onboarding.status({}));
  await step('onboarding.starterTeam', () => client.onboarding.starterTeam({}));
  await step('onboarding.createTeam', () =>
    client.onboarding.createTeam({
      starters: [{ id: 'lead', name: 'Starter lead', role: 'Coordinator' }],
      idempotencyKey: RUN_KEY,
    }),
  );
  await step('onboarding.complete', () =>
    client.onboarding.complete({ skipped: true, idempotencyKey: KEY }),
  );

  const agents = await step('agents.list', () => client.agents.list({}));
  await step('agents.get', () => client.agents.get({ id: UNKNOWN_AGENT }));
  // Drive an agent that is not the workspace lead (L10 §5.11), as `seed.ts` explains.
  const lead = all?.workspace['workspace.leadAgentId'];
  const first = agents?.items.find((row) => row.id !== lead);
  if (first) {
    const agent = await step('agents.get', () => client.agents.get({ id: first.id }));
    await step('agents.update', () =>
      client.agents.update({
        id: first.id,
        rev: agent?.rev ?? 1,
        patch: { description: 'Edited' },
      }),
    );
    await step('agents.update', () =>
      client.agents.update({ id: first.id, rev: 1, patch: { description: 'Stale' } }),
    );
    await step('agents.pause', () => client.agents.pause({ id: first.id }));
    await step('agents.resume', () => client.agents.resume({ id: first.id }));
    await step('agents.resume', () => client.agents.resume({ id: first.id }));
    const order = (agents?.items ?? []).map((row) => row.id).reverse();
    await step('agents.reorder', () => client.agents.reorder({ ids: order }));
    // Not every non-archived agent: refused (L10 §3.2).
    await step('agents.reorder', () => client.agents.reorder({ ids: [first.id] }));
    const dm = await step('conversations.create', () =>
      client.conversations.create({ kind: 'dm', agentIds: [first.id] }),
    );
    await step('conversations.create', () =>
      client.conversations.create({ kind: 'channel', agentIds: [first.id] }),
    );
    const id = dm?.value.id;
    if (id) {
      await step('conversations.get', () => client.conversations.get({ id }));
      await step('conversations.update', () => client.conversations.update({ id, pinned: true }));
      await step('conversations.markUnread', () => client.conversations.markUnread({ id }));
      await step('conversations.markRead', () => client.conversations.markRead({ id }));
      await step('conversations.finish', () => client.conversations.finish({ id }));
      await step('conversations.archive', () => client.conversations.archive({ id }));
      await step('conversations.reopen', () => client.conversations.reopen({ id }));
      await step('conversations.delete', () => client.conversations.delete({ id }));
    }
    await step('agents.archive', () => client.agents.archive({ id: first.id }));
    await step('agents.unarchive', () => client.agents.unarchive({ id: first.id }));
    await step('agents.delete', () => client.agents.delete({ id: first.id, confirmName: 'nope' }));
    await step('agents.delete', () =>
      client.agents.delete({ id: first.id, confirmName: agent?.name ?? '' }),
    );
  }
  await step('conversations.list', () => client.conversations.list({}));
  await step('search.query', () => client.search.query({ q: 'a' }));

  const topics: string[] = [];
  const feed = await step('feed.changes', () =>
    client.feed.changes({ after: head, streamId: 'contract-feed-01' }),
  );
  if (feed) {
    const end = (
      await client.system.hello({
        contractVersion: CONTRACT_VERSION,
        client: { kind: 'dev', version: '1' },
      })
    ).changeSeqHead;
    for (let cursor = head; cursor < end;) {
      const next = await feed.next();
      if (next.done) break;
      if (next.value.type !== 'items') break;
      for (const item of next.value.items) topics.push(item.topic);
      cursor = next.value.cursor;
    }
    await step('streams.ack', () =>
      client.streams.ack({ streamId: 'contract-feed-01', cursor: end }),
    );
    await step('streams.cancel', () => client.streams.cancel({ streamId: 'contract-feed-01' }));
    await feed.return(undefined);
  }
  return { outcomes, topics: [...new Set(topics)].sort() };
}

const results = new Map<string, Awaited<ReturnType<typeof script>>>();

for (const leg of LEGS) {
  describe.skipIf(!leg.enabled)(`M1 shapes on the ${leg.name} Core (L28 §5.4)`, () => {
    let backend: ContractBackend | undefined;
    const ready = (): ContractBackend => {
      if (!backend) throw new Error(`the ${leg.name} backend did not start`);
      return backend;
    };
    beforeAll(async () => {
      backend = await leg.factory('team');
    }, 30_000);
    afterAll(async () => {
      // A factory that failed has already stopped its Core.
      await backend?.close();
      backend = undefined;
    });

    it('L30 AC 2: every implemented procedure answers in the contract shapes', async () => {
      const result = await script(ready().client);
      results.set(leg.name, result);
      const called = new Set(ready().calls.map((call) => call.path));
      if (leg.name === 'mock') {
        const mock = await loadMockCore();
        for (const path of Object.keys(mock.MOCK_IMPLEMENTED)) {
          expect(called.has(path), `${path} not exercised`).toBe(true);
        }
      }
      expect(result.outcomes.filter((o) => !o.ok).map((o) => `${o.path} ${o.code}`)).toEqual([
        'settings.set settings.unknown_key',
        'agents.get agent.not_found',
        'agents.update db.conflict',
        'agents.resume agent.invalid_transition',
        'agents.reorder agent.invalid',
        'conversations.create conversation.kind_unsupported',
        'conversations.finish conversation.kind_unsupported',
        'agents.delete agent.confirm_mismatch',
      ]);
      expect(result.topics).toEqual(['agents', 'conversations', 'profile', 'settings', 'vault']);
    });
  });
}

describe.skipIf(!LEGS.every((leg) => leg.enabled))('mock and real agree (L28 §5.4)', () => {
  it('L30 AC 2: same outcomes and feed topics on both legs', () => {
    expect(results.get('mock')).toEqual(results.get('real'));
  });
});

describe('mock coverage (L30 §5.2)', () => {
  it('L30 AC 2: capabilities list exactly the implemented procedures, with the contract since', async () => {
    const mock = await loadMockCore();
    const core = mock.createMockCore({ params: new URLSearchParams('live=off') });
    const hello = await core.client.system.hello({
      contractVersion: CONTRACT_VERSION,
      client: { kind: 'dev', version: '1' },
    });
    const expected = Object.entries(mock.MOCK_IMPLEMENTED).map(([path, since]) => {
      expect(path in meta, `${path} is not a contract procedure`).toBe(true);
      expect(since).toBe(meta[path as keyof typeof meta].since);
      return `${path}@${since}`;
    });
    expect([...hello.capabilities].sort()).toEqual(expected.sort());
  });
});
