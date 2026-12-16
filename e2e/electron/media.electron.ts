import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { seedCachedPng } from '../../src/core/media/testing';
import { launch, mainWindow, rpc, supervisor } from './launch';

test('L03 §5.10: local previews decode and the Core allows a cached image only after a host grant', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'koda-media-'));
  const app = await launch(dataDir);
  try {
    const page = await mainWindow(app);
    await expect.poll(async () => (await supervisor(app)).state).toBe('running');
    const fixture = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 3;
      canvas.height = 2;
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('missing PNG'))));
      });
      const image = new Image();
      image.src = URL.createObjectURL(blob);
      try {
        await image.decode();
        return { width: image.naturalWidth, bytes: [...new Uint8Array(await blob.arrayBuffer())] };
      } finally {
        URL.revokeObjectURL(image.src);
      }
    });
    expect(fixture.width).toBe(3);

    const host = 'images.example.invalid';
    const remote = 'https://' + host + '/sample.png';
    const proxy = 'koda-img://proxy/' + Buffer.from(remote).toString('base64url');
    seedCachedPng(dataDir, remote, Uint8Array.from(fixture.bytes), Date.now());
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
    expect(await check()).toEqual({ status: 200, host: null, bytes: fixture.bytes.length });
    const width = await page.evaluate(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image.naturalWidth;
    }, proxy);
    expect(width).toBe(fixture.width);
  } finally {
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
