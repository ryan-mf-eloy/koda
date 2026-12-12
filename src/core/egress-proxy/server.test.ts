import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { testKernel } from '../kernel/testing';
import { isDeniedAddress } from './dialer';
import { randomToken } from './index';
import type { EgressProxy } from './ports';
import { createEgressProxy } from './server';
import {
  basic,
  exchange,
  fakePolicy,
  fakeUpstream,
  loopbackDialer,
  recordingApprovals,
  recordingEvents,
  tokenOf,
} from './testing';

const RUN = 'run_01JM0CK0000000000000000001';
const AGENT = 'agt_01JM0CK0000000000000000001';

let upstream: Awaited<ReturnType<typeof fakeUpstream>>;
let proxy: EgressProxy;
let approvals: ReturnType<typeof recordingApprovals>;
let events: ReturnType<typeof recordingEvents>;
let dialer: ReturnType<typeof loopbackDialer>;

function build(policy = fakePolicy({ allowed: ['pypi.org'], writeCapable: ['github.com'] })) {
  approvals = recordingApprovals();
  events = recordingEvents();
  dialer = loopbackDialer(upstream.port);
  proxy = createEgressProxy({
    policy,
    approvals,
    events,
    dialer,
    token: randomToken,
    logger: testKernel().logger,
  });
  return proxy;
}

const connectRequest = (host: string, token: string | null) =>
  `CONNECT ${host}:443 HTTP/1.1\r\nHost: ${host}:443\r\n` +
  (token === null ? '' : `Proxy-Authorization: ${basic(token)}\r\n`) +
  '\r\n';

const has = (text: string) => (received: Buffer) => received.toString('latin1').includes(text);

beforeEach(async () => {
  upstream = await fakeUpstream();
});
afterEach(async () => {
  await proxy.close();
  await upstream.close();
});

describe('egress proxy listeners (L09 §5.11)', () => {
  it('L08 AC 24: an allowed CONNECT tunnels and marks the group as connected', async () => {
    const listener = await build().open({ runId: RUN, agentId: AGENT });
    expect(listener.connected()).toBe(false);
    const token = tokenOf(listener.proxyUrl);
    const received = await exchange(
      listener.port,
      [connectRequest('pypi.org', token), 'PING\r\n'],
      has('upstream:PING'),
    );
    expect(received.toString('latin1')).toMatch(/^HTTP\/1\.1 200 Connection Established/);
    expect(listener.connected()).toBe(true);
    expect(dialer.dialled).toEqual(['pypi.org:443']);
    expect(listener.blockedHosts()).toEqual([]);
  });

  it('L08 AC 24: onConnected fires once, at the first established connection only', async () => {
    let calls = 0;
    const listener = await build().open({
      runId: RUN,
      agentId: AGENT,
      onConnected: () => {
        calls += 1;
      },
    });
    const token = tokenOf(listener.proxyUrl);
    await exchange(listener.port, [connectRequest('evil.test', token)], has('403'));
    expect(calls).toBe(0);
    for (let i = 0; i < 2; i += 1) {
      await exchange(
        listener.port,
        [connectRequest('pypi.org', token), 'PING\r\n'],
        has('upstream:PING'),
      );
    }
    expect(calls).toBe(1);
  });

  it('a throwing onConnected does not break the tunnel', async () => {
    const listener = await build().open({
      runId: RUN,
      agentId: AGENT,
      onConnected: () => {
        throw new Error('taint store down');
      },
    });
    const received = await exchange(
      listener.port,
      [connectRequest('pypi.org', tokenOf(listener.proxyUrl)), 'PING\r\n'],
      has('upstream:PING'),
    );
    expect(received.toString('latin1')).toContain('upstream:PING');
    expect(listener.connected()).toBe(true);
  });

  it('L08 AC 24: a group that made no connection is not marked', async () => {
    const listener = await build().open({ runId: RUN, agentId: AGENT });
    await exchange(
      listener.port,
      [connectRequest('evil.test', tokenOf(listener.proxyUrl))],
      has('403'),
    );
    expect(listener.connected()).toBe(false);
  });

  it('L09 AC 26: a non-listed host is refused, listed in blocked_hosts and raises one egress approval', async () => {
    const listener = await build().open({ runId: RUN, agentId: AGENT });
    const token = tokenOf(listener.proxyUrl);
    for (let i = 0; i < 2; i += 1) {
      const received = await exchange(
        listener.port,
        [connectRequest('evil.test', token)],
        has('\r\n\r\n'),
      );
      expect(received.toString('latin1')).toMatch(/^HTTP\/1\.1 403 Forbidden/);
      expect(received.toString('latin1')).toContain('X-Proxy-Error: blocked-by-koda');
    }
    expect(listener.blockedHosts()).toEqual(['evil.test']);
    expect(events.blockedEvents).toEqual([{ host: 'evil.test', reason: 'not_allowed' }]);
    expect(approvals.raised).toEqual([{ host: 'evil.test', hostClass: 'write-capable' }]);
    expect(dialer.dialled).toEqual([]);
  });

  it('a write-capable host in a fetch-only run is refused write_on_fetch_only', async () => {
    const listener = await build().open({ runId: RUN, agentId: AGENT });
    await exchange(
      listener.port,
      [connectRequest('github.com', tokenOf(listener.proxyUrl))],
      has('403'),
    );
    expect(events.blockedEvents).toEqual([{ host: 'github.com', reason: 'write_on_fetch_only' }]);
    expect(approvals.raised).toEqual([{ host: 'github.com', hostClass: 'write-capable' }]);
  });

  it('with the kill switch engaged a connection is refused and no approval is raised', async () => {
    const listener = await build(fakePolicy({ allowed: ['pypi.org'], killed: true })).open({
      runId: RUN,
      agentId: AGENT,
    });
    await exchange(
      listener.port,
      [connectRequest('pypi.org', tokenOf(listener.proxyUrl))],
      has('403'),
    );
    expect(events.blockedEvents).toEqual([{ host: 'pypi.org', reason: 'killed' }]);
    expect(approvals.raised).toEqual([]);
  });

  it('a connection without, or with a wrong, or with a closed listener token gets 407', async () => {
    const listener = await build().open({ runId: RUN, agentId: AGENT });
    const token = tokenOf(listener.proxyUrl);
    for (const sent of [null, 'not-a-token']) {
      const received = await exchange(
        listener.port,
        [connectRequest('pypi.org', sent)],
        has('\r\n\r\n'),
      );
      expect(received.toString('latin1')).toMatch(/^HTTP\/1\.1 407/);
    }
    await listener.close();
    const after = await exchange(
      listener.port,
      [connectRequest('pypi.org', token)],
      has('\r\n\r\n'),
    );
    expect(after.toString('latin1')).toMatch(/^HTTP\/1\.1 407/);
    expect(dialer.dialled).toEqual([]);
  });

  it('each listener has its own 128-bit token and attribution', async () => {
    const proxyUnderTest = build();
    const a = await proxyUnderTest.open({ runId: RUN, agentId: AGENT });
    const b = await proxyUnderTest.open({
      runId: 'run_01JM0CK0000000000000000002',
      agentId: AGENT,
    });
    expect(a.port).toBe(b.port);
    expect(tokenOf(a.proxyUrl)).not.toBe(tokenOf(b.proxyUrl));
    expect(Buffer.from(tokenOf(a.proxyUrl), 'base64url')).toHaveLength(16);
    await exchange(a.port, [connectRequest('evil.test', tokenOf(a.proxyUrl))], has('403'));
    expect(a.blockedHosts()).toEqual(['evil.test']);
    expect(b.blockedHosts()).toEqual([]);
  });

  it('forwards a plain-HTTP request in origin form without the proxy credentials', async () => {
    const listener = await build().open({ runId: RUN, agentId: AGENT });
    const token = tokenOf(listener.proxyUrl);
    await exchange(
      listener.port,
      [
        `GET http://pypi.org/simple/x?y=1 HTTP/1.1\r\nHost: pypi.org\r\n` +
          `Proxy-Authorization: ${basic(token)}\r\nProxy-Connection: keep-alive\r\n\r\n`,
      ],
      has('upstream:'),
    );
    const head = upstream.received.join('');
    expect(head).toMatch(/^GET \/simple\/x\?y=1 HTTP\/1\.1\r\n/);
    expect(head).toContain('Host: pypi.org');
    expect(head).not.toMatch(/proxy-authorization|proxy-connection/i);
    expect(head).not.toContain(token);
    expect(dialer.dialled).toEqual(['pypi.org:80']);
    expect(listener.connected()).toBe(true);
  });

  it('closing a listener cuts its open tunnels', async () => {
    const listener = await build().open({ runId: RUN, agentId: AGENT });
    const token = tokenOf(listener.proxyUrl);
    const tunnel = exchange(listener.port, [connectRequest('pypi.org', token)], () => false);
    await new Promise<void>((resolve) => {
      const check = () =>
        upstream.received.length >= 0 && listener.connected() ? resolve() : setImmediate(check);
      check();
    });
    await listener.close();
    const received = await tunnel;
    expect(received.toString('latin1')).toMatch(/^HTTP\/1\.1 200/);
  });
});

describe('egress proxy SOCKS5 (L09 §5.11)', () => {
  const greeting = Buffer.from([0x05, 0x01, 0x02]);
  const auth = (token: string) =>
    Buffer.concat([
      Buffer.from([0x01, 4]),
      Buffer.from('koda'),
      Buffer.from([Buffer.byteLength(token)]),
      Buffer.from(token),
    ]);
  const connectTo = (host: string, port: number) =>
    Buffer.concat([
      Buffer.from([0x05, 0x01, 0x00, 0x03, host.length]),
      Buffer.from(host),
      Buffer.from([port >> 8, port & 0xff]),
    ]);

  it('L08 AC 24: an allowed SOCKS CONNECT with credentials tunnels and marks the group', async () => {
    const listener = await build().open({ runId: RUN, agentId: AGENT });
    const received = await exchange(
      listener.port,
      [greeting, auth(tokenOf(listener.proxyUrl)), connectTo('pypi.org', 443), 'HELLO\r\n'],
      has('upstream:HELLO'),
    );
    expect([...received.subarray(0, 4)]).toEqual([0x05, 0x02, 0x01, 0x00]);
    expect(received[5]).toBe(0x00);
    expect(listener.connected()).toBe(true);
    expect(dialer.dialled).toEqual(['pypi.org:443']);
  });

  it('L09 AC 26: a non-listed host is refused with "not allowed by ruleset" and recorded', async () => {
    const listener = await build().open({ runId: RUN, agentId: AGENT });
    const received = await exchange(
      listener.port,
      [greeting, auth(tokenOf(listener.proxyUrl)), connectTo('evil.test', 22)],
      (r) => r.length >= 14,
    );
    expect(received[5]).toBe(0x02);
    expect(listener.blockedHosts()).toEqual(['evil.test']);
    expect(approvals.raised).toEqual([{ host: 'evil.test', hostClass: 'write-capable' }]);
  });

  it('refuses a client that offers no username/password method, or a wrong token', async () => {
    const listener = await build().open({ runId: RUN, agentId: AGENT });
    const noAuth = await exchange(
      listener.port,
      [Buffer.from([0x05, 0x01, 0x00])],
      (r) => r.length >= 2,
    );
    expect([...noAuth]).toEqual([0x05, 0xff]);
    const wrong = await exchange(
      listener.port,
      [greeting, auth('wrong-token'), connectTo('pypi.org', 443)],
      (r) => r.length >= 14,
    );
    expect(wrong[5]).toBe(0x02);
    expect(dialer.dialled).toEqual([]);
  });
});

describe('upstream address check', () => {
  it('refuses loopback, link-local, metadata and multicast answers; keeps public and private', () => {
    for (const denied of [
      '127.0.0.1',
      '::1',
      '169.254.169.254',
      '0.0.0.0',
      '224.0.0.1',
      'fe80::1',
      '::ffff:127.0.0.1',
      'nonsense',
    ]) {
      expect(isDeniedAddress(denied)).toBe(true);
    }
    for (const kept of ['93.184.216.34', '10.0.0.1', '2606:4700::1111']) {
      expect(isDeniedAddress(kept)).toBe(false);
    }
  });
});
