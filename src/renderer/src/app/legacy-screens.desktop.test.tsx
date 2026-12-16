import { act, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/design-system/primitives';
import { DataLayerProvider } from '@/services';
import { setDataLayerForTests } from '@/services/data/runtime';
import {
  createHarness,
  fixtureId,
  type Harness,
  withoutCapabilities,
} from '@/services/data/test-harness';
import type * as TargetModule from '@/services/target';
import { initI18n } from '@/shared/i18n';
import { RightPanelProvider } from '@/shared/layout';
import { GitProfilesLoader } from './git-profiles/GitProfilesLoader';
import { localeBundles, shellRoutes } from './registry';

/**
 * The screens still on `services.*` (L30 §5.3) on the desktop build: the real Core serves none of
 * their data, so each shows the app's "Coming soon" state, never a spinner that does not end, an
 * error, or a fixture value (AGENTS.md rule 12).
 */

vi.mock('@/services/target', async (original) => ({
  ...(await original<typeof TargetModule>()),
  KODA_TARGET: 'desktop',
}));
vi.mock('@/services/demo', () => ({ ON_MOCK_CORE: false }));

initI18n(localeBundles, 'en');

/** Fixture names the web build shows; none may appear on the desktop. */
const FIXTURE_TEXT = [/acme\/web/, /Checkout redesign/, /Nightly digest/];

const SCREENS: [string, string][] = [
  ['home', '/home'],
  ['tasks', '/tasks'],
  ['task workflow', '/tasks/workflow'],
  ['automations', '/automations'],
  ['an automation', '/automations/auto-1'],
  ['integrations', '/integrations'],
  ['reports', '/reports'],
  ['inbox', '/inbox'],
  ['the tools of an agent', `/agents/${fixtureId('agt', 'nova')}?section=tools`],
  ['a project', '/code/acme-web'],
  ['changes', '/code/acme-web/changes/wt-1'],
  ['pull requests', '/code/acme-web/pulls'],
  ['a pull request', '/code/acme-web/pulls/1'],
  ['issues', '/code/acme-web/issues'],
  ['pipelines', '/code/acme-web/pipelines'],
  ['a pipeline', '/code/acme-web/pipelines/p-1'],
  ['terminal', '/code/acme-web/terminal'],
];

let harness: Harness;
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  setDataLayerForTests(undefined);
  vi.useRealTimers();
});

async function open(path: string, connections = false) {
  harness = createHarness({
    target: 'desktop',
    params: 'live=off',
    ...(!connections
      ? { client: withoutCapabilities('integrations.list', 'mcp.listServers', 'mcp.listRuntimes') }
      : {}),
  });
  setDataLayerForTests(harness.layer);
  const router = createMemoryRouter(shellRoutes, { initialEntries: [path] });
  render(
    <TooltipProvider>
      <DataLayerProvider layer={harness.layer}>
        <RightPanelProvider>
          <GitProfilesLoader />
          <RouterProvider router={router} />
        </RightPanelProvider>
      </DataLayerProvider>
    </TooltipProvider>,
  );
  await advance(1_500);
}

describe('legacy screens on the desktop build', () => {
  it('serves the skills library from a Core query on desktop', async () => {
    await open('/agents/skills');
    expect(await screen.findByRole('button', { name: 'New skill' })).toBeEnabled();
    expect(harness.callsTo('skills.list')).toHaveLength(1);
    expect(screen.queryByText('Coming soon')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    for (const text of FIXTURE_TEXT) expect(screen.queryByText(text)).toBeNull();
  });

  it.each([
    ['/integrations', 'mcp.listServers'],
    [`/agents/${fixtureId('agt', 'nova')}?section=tools`, 'mcp.listServers'],
    ['/settings/integrations', 'mcp.listRuntimes'],
  ])(
    'L30 AC 15: %s uses the advertised Core account and MCP capabilities',
    async (path, procedure) => {
      await open(path, true);
      await waitFor(() => expect(harness.callsTo(procedure).length).toBeGreaterThan(0));
      expect(harness.callsTo('integrations.list').length).toBeGreaterThan(0);
      expect(screen.queryByText('Coming soon')).toBeNull();
      expect(screen.queryByRole('status')).toBeNull();
      for (const text of FIXTURE_TEXT) expect(screen.queryByText(text)).toBeNull();
    },
  );

  it.each(SCREENS)('%s shows "Coming soon" and no loader or fixture', async (_name, path) => {
    await open(path);
    await waitFor(() => expect(screen.getAllByText('Coming soon').length).toBeGreaterThan(0));
    // No page loader left spinning.
    expect(screen.queryByRole('status')).toBeNull();
    for (const text of FIXTURE_TEXT) expect(screen.queryByText(text)).toBeNull();
  });

  it.each([
    ['the Git profiles', '/settings/git'],
    ['the integrations summary', '/settings/integrations'],
  ])('%s of the settings say "Coming soon" too', async (_name, path) => {
    await open(path);
    await waitFor(() => expect(screen.getAllByText('Coming soon').length).toBeGreaterThan(0));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
