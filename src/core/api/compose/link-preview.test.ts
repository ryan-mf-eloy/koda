import { afterEach, beforeEach, expect, it } from 'vitest';
import {
  startConnectProxy,
  startTlsUpstream,
  TEST_TLS,
  type TlsUpstream,
  type ConnectProxy,
} from '../../../../test/fake-provider-http';
import { createInProcessClient, openTestCore } from '../testing';

const PAGE = 'https://' + TEST_TLS.host;
const PUBLIC = '93.184.216.34';
const requests: string[] = [];
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7ioAAAAASUVORK5CYII=',
  'base64',
);
let page: TlsUpstream;
let proxy: ConnectProxy;
let app: ReturnType<typeof openTestCore>;

beforeEach(async () => {
  requests.length = 0;
  page = await startTlsUpstream((req, res) => {
    requests.push(req.url ?? '');
    if (req.url === '/private') {
      res.writeHead(302, { Location: 'http://internal.example/pixel' });
      res.end();
    } else if (req.url === '/logo.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(png);
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(
        '<title>Research &amp; reports</title><meta property="og:image" content="/logo.png"><link rel="icon" href="/logo.png">',
      );
    }
  });
  proxy = await startConnectProxy('tunnel', page.port);
  app = openTestCore({}, undefined, {
    ports: {
      network: {
        testPreviewCa: TEST_TLS.cert,
        resolver: (host) => Promise.resolve([host === 'internal.example' ? '10.0.0.5' : PUBLIC]),
        proxy: { httpsProxy: proxy.url },
      },
    },
  });
});

afterEach(async () => {
  await app.close();
  await proxy.close();
  await page.close();
});

it('L03 AC 14: a requested link preview grants neither the host nor its Open Graph image', async () => {
  const api = createInProcessClient(app.core);
  const url = PAGE + '/story';
  const result = await api.links.preview({ url });
  expect(result.value).toEqual({
    url,
    title: 'Research & reports',
    site: TEST_TLS.host,
    remoteImage: { url: PAGE + '/logo.png', host: TEST_TLS.host },
  });
  expect(requests).toEqual(['/story']);
  expect(proxy.connects).toContain(PUBLIC + ':443');
  expect((await api.media.listHosts({})).items.map((item) => item.host)).not.toContain(
    TEST_TLS.host,
  );
  await api.media.addHost({ host: TEST_TLS.host });
  const { value } = await api.links.preview({ url });
  expect(value.image).toMatch(/^koda-blob:\/\/blb_/);
  expect(value.favicon).toBe(value.image);
  expect(value.remoteImage).toBeUndefined();
  expect(requests).toEqual(['/story', '/story', '/logo.png']);
  expect(
    app.core.db.conn
      .prepare("select count(*) from blob_refs where owner_kind='link_preview'")
      .pluck()
      .get(),
  ).toBe(1);
});

it('L03 AC 16: DNS and redirect checks precede the proxy connection on every preview hop', async () => {
  const api = createInProcessClient(app.core);
  await expect(api.links.preview({ url: 'http://internal.example/start' })).rejects.toMatchObject({
    code: 'net.ssrf_blocked',
  });
  expect(proxy.connects).toEqual([]);
  await expect(api.links.preview({ url: PAGE + '/private' })).rejects.toMatchObject({
    code: 'net.ssrf_blocked',
  });
  expect(requests).toEqual(['/private']);
  expect(proxy.connects).toEqual([PUBLIC + ':443']);
});
