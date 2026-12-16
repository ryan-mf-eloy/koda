import { expect } from '@playwright/test';
import { test } from './desktop';
import { prepareImage } from './image-fixture';
import { mainWindow, rpc, supervisor } from './launch';

test('L03 §5.10: local previews decode and the Core allows a cached image only after a host grant', async ({
  desktop,
}) => {
  const app = await desktop.launch();
  const page = await mainWindow(app);
  await expect.poll(async () => (await supervisor(app)).state).toBe('running');
  const {
    host,
    remote,
    width: expectedWidth,
    byteLength,
  } = await prepareImage(page, desktop.dataDir);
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
});
