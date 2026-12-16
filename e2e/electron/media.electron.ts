import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { prepareImage } from './image-fixture';
import { launch, mainWindow, rpc, supervisor } from './launch';

test('L03 §5.10: local previews decode and the Core allows a cached image only after a host grant', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'koda-media-'));
  const app = await launch(dataDir);
  try {
    const page = await mainWindow(app);
    await expect.poll(async () => (await supervisor(app)).state).toBe('running');
    const { host, remote, width: expectedWidth, byteLength } = await prepareImage(page, dataDir);
    expect(expectedWidth).toBe(3);
    const proxy = 'koda-img://proxy/' + Buffer.from(remote).toString('base64url');
    const check = () =>
      app.evaluate(async ({ session }, url) => {
        const response = await session.defaultSession.fetch(url);
        return {
          status: response.status,
          host: response.headers.get('x-koda-blocked-host'),
          bytes: (await response.arrayBuffer()).byteLength,
        };
      }, proxy);
    expect(await check()).toEqual({ status: 403, host, bytes: 0 });
    await rpc(app, 'media.addHost', { host });
    expect(await check()).toEqual({ status: 200, host: null, bytes: byteLength });
    const width = await page.evaluate(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image.naturalWidth;
    }, proxy);
    expect(width).toBe(expectedWidth);
  } finally {
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
