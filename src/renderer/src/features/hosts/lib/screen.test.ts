import { expect, it } from 'vitest';
import type { HostDetailView } from '@/services';
import { createHarness } from '@/services/data/test-harness';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { hostScreen } from './screen';

type Caps = NonNullable<HostDetailView['capabilities']>;

function caps(kind: Caps['display']['kind'], arch = 'x86_64') {
  const { core, layer } = createHarness({ target: 'web', params: 'live=off' });
  layer.dispose();
  core.dispose();
  const [known] = [...core.state.hosts.rows.values()].flatMap((host) => host.capabilities ?? []);
  if (!known) throw new Error('the seed has a host');
  return { capabilities: { ...known, arch, display: { kind, permissions: null } } };
}

it('L23 §5.11: the card of a host says why agents cannot use its screen', () => {
  expect(hostScreen({}, true)).toBe('unknown');
  expect(hostScreen(caps(null), true)).toBe('none');
  expect(hostScreen(caps('wayland'), true)).toBe('wayland');
  expect(hostScreen(caps('aqua', 'arm64'), true)).toBe('mac');
  expect(hostScreen(caps('win-interactive'), true)).toBe('windows');
  expect(hostScreen(caps('x11', 'aarch64'), true)).toBe('processor');
  expect(hostScreen(caps('x11'), false)).toBe('off');
  expect(hostScreen(caps('x11'), undefined)).toBe('unknown');
  expect(hostScreen(caps('x11'), true)).toBe('ready');
  for (const { screen } of [en, ptBR])
    expect(Object.keys(screen)).toEqual(
      expect.arrayContaining(['none', 'wayland', 'mac', 'windows', 'processor', 'off', 'ready']),
    );
});
