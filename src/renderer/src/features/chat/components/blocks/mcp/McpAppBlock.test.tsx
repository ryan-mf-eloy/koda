import { render, screen } from '@testing-library/react';
import { DataLayerProvider } from '@/services';
import { createHarness, wrapClient } from '@/services/data/test-harness';
import { setDataLayerForTests } from '@/services/data/runtime';
import { initI18n } from '@/shared/i18n';
import { McpAppBlock } from './McpAppBlock';

initI18n({}, 'en');
const block = {
  type: 'mcp-app' as const,
  serverId: 'mcp_1',
  toolCallId: 'stp_1',
  frameBlobId: 'blb_' + 'a'.repeat(64),
  resourceUri: 'ui://widget',
  connectDomains: ['https://approved.test'],
};
it.each(['desktop', 'pwa'] as const)(
  'L15 AC 18: mounts the %s block with the approved policy and isolated sandbox',
  async (target) => {
    const html = '<main>widget</main>';
    const register = vi.fn(async () => ({
      value: { url: 'koda-frame://' + 'a'.repeat(32) + '/' },
      changeSeq: 0,
    }));
    const h = createHarness({
      target,
      client(core) {
        core.state.settings.set('labs.mcpApps', true);
        const { system } = core.client;
        const add = (capabilities: string[]) => [
          ...capabilities,
          'frames.register@0.5',
          'blobs.read@0.5',
        ];
        const client = {
          ...core.client,
          system: {
            ...system,
            hello: async (...args: Parameters<typeof system.hello>) => {
              const hello = await system.hello(...args);
              return { ...hello, capabilities: add(hello.capabilities) };
            },
            boot: async (...args: Parameters<typeof system.boot>) => {
              const boot = await system.boot(...args);
              return {
                ...boot,
                hello: { ...boot.hello, capabilities: add(boot.hello.capabilities) },
              };
            },
          },
        };
        return wrapClient(client, (path, call) => {
          if (path === 'frames.register') return register;
          if (path === 'blobs.read')
            return async () => ({ bytes: btoa(html), totalBytes: html.length, mime: 'text/html' });
          return call;
        });
      },
    });
    setDataLayerForTests(h.layer);
    try {
      render(
        <DataLayerProvider layer={h.layer}>
          <McpAppBlock block={block} />
        </DataLayerProvider>,
      );
      const iframe = await screen.findByTitle(block.resourceUri);
      expect(iframe.getAttribute('sandbox')).toBe('allow-scripts');
      if (target === 'desktop') expect(iframe.getAttribute('src')).toMatch(/^koda-frame:/);
      else {
        expect(iframe.getAttribute('srcdoc')).toMatch(
          /^<meta http-equiv="Content-Security-Policy".*connect-src https:\/\/approved.test/,
        );
        expect(register).not.toHaveBeenCalled();
      }
    } finally {
      setDataLayerForTests(undefined);
      h.layer.dispose();
      h.core.dispose();
    }
  },
);
