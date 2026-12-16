import { expect, it } from 'vitest';
import { KODA_OAUTH_REDIRECTS } from '@koda/contracts/oauth';
import { listenOAuth } from './index';
it('L15 AC 7, L15 AC 9, L15 AC 28: reserve all fixed ports, fall back to ephemeral DCR and keep invalid callbacks out', async () => {
  const ctl = new AbortController();
  const open = (ephemeral = false) =>
    listenOAuth({ state: 'test-state', ephemeral, signal: ctl.signal });
  try {
    const first = await open();
    expect(first.uri).toBe(KODA_OAUTH_REDIRECTS[0]);
    expect((await open()).uri).toBe(KODA_OAUTH_REDIRECTS[1]);
    expect((await open()).uri).toBe(KODA_OAUTH_REDIRECTS[2]);
    await expect(open()).rejects.toMatchObject({ code: 'mcp.oauth_ports_unavailable' });
    const extra = await open(true);
    expect(extra.ephemeral).toBe(true);
    expect(KODA_OAUTH_REDIRECTS).not.toContain(extra.uri);
    for (const query of ['', '?state=bad', '?state=test-state&state=bad']) {
      const r = await fetch(first.uri + query);
      expect(r.status).toBe(400);
      await r.text();
    }
    const valid = await fetch(first.uri + '?state=test-state&code=sample');
    expect(valid.status).toBe(200);
    expect(await valid.text()).not.toMatch(/sample|script|test-state/);
    expect((await first.callback)?.get('code')).toBe('sample');
    ctl.abort();
    expect(await extra.callback).toBeNull();
  } finally {
    ctl.abort();
  }
});
