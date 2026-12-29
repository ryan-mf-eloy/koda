import { Buffer } from 'node:buffer';
import type { BridgeParams, BridgeResult, CoreToMainMethod } from '@koda/contracts/host-bridge';
import { KodaError } from '@koda/contracts/errors';
import { isOpenableExternalUrl } from '@koda/contracts/security/external-url';
import { createVaultAnchorHandlers, type AnchorKeychain } from './bridge/vault-anchor';
import type { MainClock } from './crash-history';
import type { DeskHandlers } from './desk-handlers';
import type { MainStrings } from './strings';

/** What main's side of the bridge needs from Electron (`electron-host.ts` in production). */
export interface HostApi {
  readLegacySettings?(): Promise<BridgeResult<'legacy.readUiSettings'>>;
  openExternal(url: string): Promise<void>;
  showItemInFolder(path: string): void;
  openPath(path: string): Promise<string>;
  trashItem(path: string): Promise<void>;
  vault: {
    backend(): string;
    asyncAvailable(): Promise<boolean>;
    encrypt(plain: string): Promise<Buffer>;
    decrypt(wrapped: Buffer): Promise<string>;
  };
  pickFolder(options: { title?: string; defaultPath?: string }): Promise<string | null>;
  pickFiles(options: {
    title?: string;
    multiple: boolean;
    extensions?: string[];
  }): Promise<string[]>;
  pickSave(options: {
    title?: string;
    defaultName?: string;
    extensions?: string[];
  }): Promise<string | null>;
  confirm(options: { title: string; detail: string }): Promise<boolean>;
  clipboard: { read(): Promise<string> | string; write(text: string): void; clear(): void };
  setLoginItem(openAtLogin: boolean): { ok: boolean; method: string };
  /** `null` where the platform's mechanism cannot be read (L29 tracks). */
  getLoginItem(): boolean | null;
  removeLoginItem(): { ok: boolean; method: string };
  setThemeSource(source: 'system' | 'light' | 'dark'): void;
  environment(): { systemLanguages: string[]; reducedMotion: boolean };
  appMetrics(): BridgeResult<'os.appMetrics'>;
}

type Handlers = {
  [M in CoreToMainMethod]: (params: BridgeParams<M>) => Promise<BridgeResult<M>>;
};

const OK = { ok: true } as const;

/**
 * Main's answers to every M1 Core → main call (L01 §3.6). Params arrive validated by the
 * supervisor. Secrets (keys, clipboard values) are never logged or kept.
 */
export function createBridgeHandlers(deps: {
  host: HostApi;
  clock: MainClock;
  strings: MainStrings;
  /** Notifications, the badge, idle time and wake timers (`desk.ts`). */
  desk?: DeskHandlers | undefined;
  /** macOS only, with the `koda-keychain` addon loaded (L03 §5.14). */
  anchorKeychain?: AnchorKeychain;
}): (method: CoreToMainMethod, params: unknown) => Promise<unknown> {
  const { host, strings } = deps;
  const title = (key: string | undefined) => (key ? strings.t(key) : undefined);
  let cancelClipboardClear: (() => void) | undefined;

  const handlers: Handlers = {
    async 'vault.backend'() {
      return { backend: host.vault.backend(), asyncAvailable: await host.vault.asyncAvailable() };
    },
    async 'vault.wrap'({ key }) {
      try {
        return { wrapped: (await host.vault.encrypt(key)).toString('base64') };
      } catch {
        throw new KodaError('vault.unreadable', { detail: 'wrap failed' });
      }
    },
    async 'vault.unwrap'({ wrapped }) {
      try {
        return { key: await host.vault.decrypt(Buffer.from(wrapped, 'base64')) };
      } catch {
        throw new KodaError('vault.unreadable', { detail: 'unwrap failed' });
      }
    },
    'legacy.readUiSettings': () => host.readLegacySettings?.() ?? Promise.resolve(null),
    async 'os.pickFolder'(params) {
      const options = { title: title(params.titleKey), defaultPath: params.defaultPath };
      return { path: await host.pickFolder(dropUndefined(options)) };
    },
    async 'os.pickFiles'(params) {
      const options = {
        title: title(params.titleKey),
        multiple: params.multiple ?? false,
        extensions: params.extensions,
      };
      return { paths: await host.pickFiles(dropUndefined(options)) };
    },
    async 'os.pickSave'(params) {
      const options = {
        title: title(params.titleKey),
        defaultName: params.defaultName,
        extensions: params.extensions,
      };
      return { path: await host.pickSave(dropUndefined(options)) };
    },
    async 'os.openExternal'({ url, source }) {
      // L03 §5.12: main re-checks what the Core already checked; nothing else is ever opened.
      if (!isOpenableExternalUrl(url, source)) throw new KodaError('net.blocked_scheme');
      await host.openExternal(url);
      return OK;
    },
    'os.environment': () => Promise.resolve(host.environment()),
    'os.showItemInFolder'({ path }) {
      host.showItemInFolder(path);
      return Promise.resolve(OK);
    },
    async 'os.openPath'({ path }) {
      const error = await host.openPath(path).catch(nativeFailure);
      if (error) nativeFailure();
      return OK;
    },
    async 'os.trashItem'({ path }) {
      await host.trashItem(path).catch(nativeFailure);
      return OK;
    },
    async 'os.confirm'(params) {
      const confirmed = await host.confirm({
        title: strings.t(params.titleKey, params.params),
        detail: strings.t(params.detailKey, params.params),
      });
      return { confirmed };
    },
    'os.clipboardWriteSecret'({ value, clearAfterMs }) {
      cancelClipboardClear?.();
      host.clipboard.write(value);
      cancelClipboardClear = deps.clock.setTimer(clearAfterMs, () => {
        cancelClipboardClear = undefined;
        // Only our own value is cleared; something copied since then stays.
        void Promise.resolve(host.clipboard.read()).then((current) => {
          if (current === value) host.clipboard.clear();
        });
      });
      return Promise.resolve(OK);
    },
    'os.setLoginItem': ({ openAtLogin }) => Promise.resolve(host.setLoginItem(openAtLogin)),
    'os.getLoginItem': () => Promise.resolve({ openAtLogin: host.getLoginItem() }),
    'os.setThemeSource'({ source }) {
      host.setThemeSource(source);
      return Promise.resolve(OK);
    },
    'loginItem.remove': () => Promise.resolve(host.removeLoginItem()),
    // L03 §5.14: the Keychain anchor on macOS when the `koda-keychain` addon is given (it does
    // not exist yet, m3-verify); otherwise `unsupported` and the Core keeps it in kernel_meta.
    ...createVaultAnchorHandlers(deps.anchorKeychain),
    'os.appMetrics': () => Promise.resolve(host.appMetrics()),
    // M3 freeze: declared in the contract, built by their packages (A: tray and the kill-switch
    // shortcut). Until then they refuse honestly.
    'os.globalShortcut.register': () => notYet('os.globalShortcut.register'),
    'os.globalShortcut.unregister': () => notYet('os.globalShortcut.unregister'),
    'tray.setState': () => notYet('tray.setState'),
    ...(deps.desk ?? NO_DESK),
    // M9 freeze: built by the desktop package.
    'computer.displays': () => notYet('computer.displays'),
    'computer.capture': () => notYet('computer.capture'),
    'computer.startDriver': () => notYet('computer.startDriver'),
    'computer.indicator.show': () => notYet('computer.indicator.show'),
    'computer.indicator.update': () => notYet('computer.indicator.update'),
    'computer.indicator.hide': () => notYet('computer.indicator.hide'),
    'computer.browserProcess': () => notYet('computer.browserProcess'),
    'computer.approvalPanel.show': () => notYet('computer.approvalPanel.show'),
    'computer.approvalPanel.update': () => notYet('computer.approvalPanel.update'),
    'computer.approvalPanel.hide': () => notYet('computer.approvalPanel.hide'),
    'computer.selfTest': () => notYet('computer.selfTest'),
    'computer.wasInjected': () => notYet('computer.wasInjected'),
    'computer.permissions': () => notYet('computer.permissions'),
    'computer.requestPermission': () => notYet('computer.requestPermission'),
  };

  return (method, params) => {
    const handler = handlers[method] as (params: unknown) => Promise<unknown>;
    return handler(params);
  };
}

/** A process that gave no desk has drawn nothing and armed nothing. */
const NO_DESK: DeskHandlers = {
  'os.idleTime': () => notYet('os.idleTime'),
  'os.setBadge': () => notYet('os.setBadge'),
  'notify.show': () => notYet('notify.show'),
  'notify.withdraw': () => notYet('notify.withdraw'),
  'power.scheduleWake': () => notYet('power.scheduleWake'),
  'power.cancelWake': () => notYet('power.cancelWake'),
  'power.cancelAllWakes': () => Promise.resolve({ ok: true, removed: 0 }),
};

// Electron includes local paths in both rejected promises and openPath's error string.
function nativeFailure(): never {
  throw new KodaError('artifact.path_forbidden');
}

function notYet(method: CoreToMainMethod): Promise<never> {
  return Promise.reject(new KodaError('core.internal', { detail: `${method} is not built yet` }));
}

function dropUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}
