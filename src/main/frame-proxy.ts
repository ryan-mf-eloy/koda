import { frameCsp } from '@koda/contracts/security/frame-csp';

export function connectHosts(domains: readonly string[]) {
  const hosts = new Set<string>();
  for (const raw of domains) {
    const origin = URL.parse(raw);
    if (!origin || origin.port || origin.protocol !== 'https:') continue;
    if (origin.hostname === 'localhost' || origin.hostname.endsWith('.localhost')) continue;
    if (frameCsp([raw]).includes('connect-src ' + origin.origin + ';')) hosts.add(origin.hostname);
  }
  return hosts;
}

export function canConnect(raw: string, allowed: ReadonlySet<string>) {
  const url = URL.parse(raw);
  return (
    !!url &&
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.port &&
    allowed.has(url.hostname)
  );
}

const PROXY = 'PROXY 127.0.0.1:9';

function script(hosts: ReadonlySet<string>) {
  const names = JSON.stringify([...hosts].sort());
  const pac =
    'function FindProxyForURL(url, host) { return ' +
    names +
    '.indexOf(host) !== -1 ? "DIRECT" : "' +
    PROXY +
    '"; }';
  return 'data:application/x-ns-proxy-autoconfig;base64,' + Buffer.from(pac).toString('base64');
}

/** Serialize PAC changes so a slow installation cannot reopen a revoked destination. */
export function frameProxy(install: (pac: string) => Promise<void>, devServerUrl?: string) {
  const dev = devServerUrl ? new URL(devServerUrl).hostname : undefined;
  const registrations = new Map<number, ReadonlySet<string>>();
  let tail = Promise.resolve();
  function update() {
    const apply = async () => {
      const hosts = new Set(dev ? [dev] : []);
      for (const list of registrations.values()) for (const host of list) hosts.add(host);
      await install(script(hosts));
    };
    tail = tail.then(apply, apply);
    return tail;
  }
  return {
    start: update,
    async set(key: number, hosts: ReadonlySet<string>) {
      registrations.set(key, hosts);
      await update();
    },
    async release(key: number) {
      if (!registrations.delete(key)) return;
      // Retry from the current map, so a transient session error cannot retain the old PAC.
      await update().catch(update);
    },
  };
}
