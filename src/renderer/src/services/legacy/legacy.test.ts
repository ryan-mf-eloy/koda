import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KodaError } from '@koda/contracts/errors';
import { fixtureId } from '../mock-core';
import { createHarness } from '../data/test-harness';
import { isLegacyUnavailable, legacyServices } from './adapters';
import { LEGACY_KEYS, importLegacySettings } from './local-storage';
import { migrateSidebarV1, sidebarV1Commands, type SidebarCommand } from './sidebar-v1';

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

const persist = (state: unknown) => JSON.stringify({ state, version: 0 });

describe('legacy settings import, renderer path (L30 §5.10.1)', () => {
  it('L30 AC 16: with both keys present, one settings.importLegacy carrying both, no other settings command, then both keys deleted', async () => {
    const h = createHarness({ target: 'web' });
    await vi.advanceTimersByTimeAsync(0);
    localStorage.setItem(LEGACY_KEYS.preferences, persist({ theme: 'light', telemetry: true }));
    localStorage.setItem(
      LEGACY_KEYS.settings,
      persist({ branchPrefix: 'feat/', badge: true, permissionMode: 'full-access' }),
    );
    const outcome = await importLegacySettings(localStorage, (input) =>
      h.layer.runCommand('settings.importLegacy', input),
    );
    expect(outcome).toBe('imported');
    const settingsCommands = h.calls.filter(
      (call) => call.path.startsWith('settings.') && call.path !== 'settings.all',
    );
    expect(settingsCommands.map((call) => call.path)).toEqual(['settings.importLegacy']);
    expect(settingsCommands[0]?.input).toMatchObject({
      preferences: { theme: 'light', telemetry: true },
      settings: { branchPrefix: 'feat/', badge: true, permissionMode: 'full-access' },
    });
    expect(localStorage.getItem(LEGACY_KEYS.preferences)).toBeNull();
    expect(localStorage.getItem(LEGACY_KEYS.settings)).toBeNull();

    // The mock applied what L30 §5.10.1 says: theme and the branch prefix; the rest skipped.
    expect(h.core.state.setting('theme')).toBe('light');
    expect(h.core.state.setting('git.branchPrefix')).toBe('feat/');
    expect(h.core.state.legacyReview.get('permissionMode')).toBe('full-access');
    expect(h.core.state.setting('permissionMode')).toBe('ask');
  });

  it('L30 AC 16: with neither key present, no call', async () => {
    const run = vi.fn(() => Promise.resolve());
    expect(await importLegacySettings(localStorage, run)).toBe('none');
    expect(run).not.toHaveBeenCalled();
  });

  it('keeps the keys when the call fails (retried next load)', async () => {
    localStorage.setItem(LEGACY_KEYS.preferences, persist({ theme: 'light' }));
    const outcome = await importLegacySettings(localStorage, () =>
      Promise.reject(new Error('down')),
    );
    expect(outcome).toBe('kept');
    expect(localStorage.getItem(LEGACY_KEYS.preferences)).not.toBeNull();
  });
});

describe('koda.sidebar v1 → v2 (L30 §5.10)', () => {
  const v1 = {
    sections: [{ id: 'agents', items: [] }],
    expanded: { 'repo:web': true as const },
    pinned: { 'conversation:launch': true as const, 'repo:web': true as const },
    muted: { 'conversation:dm-rune': true as const },
    archived: { 'conversation:dm-echo': true as const, 'conversation:gone': true as const },
    readOverride: { 'dm-nova': 'read' as const },
    unreadOnly: true,
  };
  const resolve = (id: string) =>
    ['launch', 'dm-rune', 'dm-echo', 'dm-nova'].includes(id) ? fixtureId('cnv', id) : undefined;

  it('L30 AC 17: a pinned, a muted, an archived and a read-overridden conversation give four commands once and a v2 without the flags', async () => {
    const h = createHarness({ target: 'web' });
    await vi.advanceTimersByTimeAsync(0);
    const sent: SidebarCommand[] = [];
    const v2 = await migrateSidebarV1(v1, resolve, (command) => {
      sent.push(command);
      return h.layer.runCommand(command.path, command.input);
    });
    expect(sent).toEqual([
      { path: 'conversations.update', input: { id: fixtureId('cnv', 'launch'), pinned: true } },
      { path: 'conversations.update', input: { id: fixtureId('cnv', 'dm-rune'), muted: true } },
      { path: 'conversations.archive', input: { id: fixtureId('cnv', 'dm-echo') } },
      { path: 'conversations.markRead', input: { id: fixtureId('cnv', 'dm-nova') } },
    ]);
    for (const path of [
      'conversations.update',
      'conversations.archive',
      'conversations.markRead',
    ]) {
      expect(h.callsTo(path).length).toBe(path === 'conversations.update' ? 2 : 1);
    }
    expect(v2).toEqual({
      sections: v1.sections,
      expanded: v1.expanded,
      unreadOnly: true,
      repoFlags: { pinned: { 'repo:web': true }, archived: {} },
    });
    expect(Object.keys(v2)).not.toContain('pinned');
    expect(h.core.state.conversation(fixtureId('cnv', 'dm-echo')).status).toBe('archived');
    expect(h.core.state.conversation(fixtureId('cnv', 'dm-rune')).muted).toBe(true);
  });

  it('drops failing commands and still returns v2', async () => {
    const v2 = await migrateSidebarV1(v1, resolve, () => Promise.reject(new Error('x')));
    expect(v2.unreadOnly).toBe(true);
  });

  it('ignores conversations the Core does not know', () => {
    expect(sidebarV1Commands({ pinned: { 'conversation:gone': true } }, resolve)).toEqual([]);
  });
});

describe('legacy adapters (L30 §5.3)', () => {
  it('serve fixtures on the web target', async () => {
    const tasks = await legacyServices('web').tasks.list();
    expect(tasks.length).toBeGreaterThan(0);
  });

  it('serve no fixture on the desktop or PWA: every method is unavailable', async () => {
    for (const target of ['desktop', 'pwa'] as const) {
      const error = await legacyServices(target)
        .tasks.list()
        .catch((caught: unknown) => caught);
      expect(isLegacyUnavailable(error)).toBe(true);
    }
  });
});

describe('legacy routing to the M3 procedures (L30 §5.3)', () => {
  it('chat.messages and chat.slashCommands read messages.list and chat.slashCommands', async () => {
    const h = createHarness({ target: 'web' });
    await vi.advanceTimersByTimeAsync(0);
    const routed = legacyServices('web', h.core.client, (ref) => ref.key);
    const messages = await routed.chat.messages('dm-nova');
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]?.conversationId).toBe('dm-nova');
    const commands = await routed.chat.slashCommands('dm-nova');
    expect(commands.some((command) => command.name === 'clear')).toBe(true);
    expect(commands.some((command) => command.name.startsWith('/'))).toBe(false);
    expect(h.callsTo('messages.list')).toHaveLength(1);
  });

  it('agents.activityScript is gone: the simulator lives in the mock Core', async () => {
    const h = createHarness({ target: 'web' });
    const routed = legacyServices('web', h.core.client);
    const error = await routed.agents.activityScript().catch((caught: unknown) => caught);
    expect(isLegacyUnavailable(error)).toBe(true);
  });

  it('session.status has no view when the snapshot holds unknowns (seed=empty)', async () => {
    const h = createHarness({ target: 'web', params: 'live=off&seed=empty' });
    const routed = legacyServices('desktop', h.core.client);
    const error = await routed.session.status().catch((caught: unknown) => caught);
    expect(isLegacyUnavailable(error)).toBe(true);
  });

  it('a procedure the Core does not serve reads as unavailable', async () => {
    const h = createHarness({
      target: 'desktop',
      client: (core) =>
        ({
          ...core.client,
          status: {
            ...core.client.status,
            snapshot: () => Promise.reject(new KodaError('rpc.not_found')),
          },
        }) as typeof core.client,
    });
    const routed = legacyServices('desktop', h.client);
    const error = await routed.session.status().catch((caught: unknown) => caught);
    expect(isLegacyUnavailable(error)).toBe(true);
  });
});
