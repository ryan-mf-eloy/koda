import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type ElectronApplication } from '@playwright/test';
import sharp from 'sharp';
import type { KodaClient } from '@koda/contracts/rpc';
import { READ_BYTES } from '../../src/contracts/entities/uploads';
import { test } from './desktop';
import { prepareArtifactOutput } from './frame-page';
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

async function commitImage(app: ElectronApplication, name: string, bytes: Buffer) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  type Uploads = KodaClient['uploads'];
  const {
    value: { uploadId },
  } = await rpc<Awaited<ReturnType<Uploads['begin']>>>(app, 'uploads.begin', {
    name,
    size: bytes.byteLength,
    sha256,
  });
  await rpc(app, 'uploads.append', { uploadId, offset: 0, bytes: bytes.toString('base64') });
  const { value: ref } = await rpc<Awaited<ReturnType<Uploads['commit']>>>(app, 'uploads.commit', {
    uploadId,
    sha256,
  });
  return { ref, uploadId };
}

async function readImage(app: ElectronApplication, blobId: string, derivative?: 'display-image') {
  const file = await rpc<Awaited<ReturnType<KodaClient['blobs']['read']>>>(app, 'blobs.read', {
    blobId,
    offset: 0,
    length: READ_BYTES,
    ...(derivative ? { derivative } : {}),
  });
  const bytes = Buffer.from(file.bytes, 'base64');
  expect(bytes.length).toBe(file.totalBytes);
  return sharp(bytes).metadata();
}

test('L26 AC 26: the desktop converts an oriented JPEG into a private PNG and display image', async ({
  desktop,
}) => {
  const jpeg = await sharp({ create: { width: 60, height: 40, channels: 3, background: 'red' } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  expect((await sharp(jpeg).metadata()).exif !== undefined).toBe(true);
  const app = await desktop.launch();
  await mainWindow(app);
  const { uploadId, ref } = await commitImage(app, 'portrait.jpg', jpeg);
  expect([ref.mime, ref.width, ref.height]).toEqual(['image/jpeg', 40, 60]);
  const { value: profile } = await rpc<Awaited<ReturnType<KodaClient['profile']['setAvatar']>>>(
    app,
    'profile.setAvatar',
    { uploadId },
  );
  if (!profile.avatarUrl) throw new Error('Missing avatar after desktop conversion');
  const blobId = new URL(profile.avatarUrl).hostname;
  for (const derivative of [undefined, 'display-image'] as const) {
    const { format, width, height, exif } = await readImage(app, blobId, derivative);
    expect([format, width, height, exif === undefined]).toEqual([
      derivative ? 'jpeg' : 'png',
      512,
      512,
      true,
    ]);
  }
});

test('L14 AC 13: the desktop reads image artifacts without restarting the Core', async ({
  desktop,
}) => {
  const app = await desktop.launch();
  await mainWindow(app);
  await rpc(app, 'vault.setup', { method: 'passphrase', passphrase: desktop.passphrase });
  const { agentId, dir } = await prepareArtifactOutput(app, desktop);
  const epoch = (await supervisor(app)).coreEpoch;
  const pixels = { width: 40, height: 60, channels: 3, background: 'red' } as const;
  // L14 accepts TIFF uploads but does not classify TIFF as an artifact.
  const tiff = await sharp({ create: pixels }).tiff().toBuffer();
  const { ref } = await commitImage(app, 'swatch.tiff', tiff);
  expect([ref.mime, ref.width, ref.height]).toEqual(['image/tiff', 40, 60]);
  for (const ext of ['png', 'jpeg', 'webp', 'gif', 'avif', 'svg'] as const) {
    await test.step('Check ' + ext, async () => {
      const path = 'swatch.' + ext;
      const bytes =
        ext === 'svg'
          ? Buffer.from(
              '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="60"><rect width="30" height="60" fill="#53a"/></svg>',
            )
          : await sharp({ create: pixels }).toFormat(ext).toBuffer();
      await writeFile(join(dir, path), bytes);
      const {
        value: { id },
      } = await rpc<{ value: { id: string } }>(app, 'artifacts.track', { agentId, path });
      const content = await rpc<Awaited<ReturnType<KodaClient['artifacts']['content']>>>(
        app,
        'artifacts.content',
        { id, purpose: 'viewer' },
      );
      if (content?.type !== 'image') throw new Error('Missing image preview for ' + ext);
      const transparent = ext === 'svg';
      expect([content.width, content.height, content.transparent]).toEqual([40, 60, transparent]);
      const url = new URL(content.src);
      expect([url.protocol, url.searchParams.get('derivative')]).toEqual([
        'koda-blob:',
        'display-image',
      ]);
      const meta = await readImage(app, url.hostname, 'display-image');
      expect([meta.format, meta.width, meta.height, meta.hasAlpha]).toEqual([
        transparent ? 'png' : 'jpeg',
        40,
        60,
        transparent,
      ]);
      expect((await supervisor(app)).coreEpoch, ext).toBe(epoch);
    });
  }
});
