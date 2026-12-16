import { app, session } from 'electron';
import { APP_ORIGIN, APP_SCHEME, IMAGE_SCHEME } from './protocol';

const UI_SCHEMES = new Set([
  APP_SCHEME + ':',
  IMAGE_SCHEME + ':',
  'koda-blob:',
  'koda-frame:',
  'koda-artifact:',
  'data:',
  'blob:',
  'devtools:',
]);

function allowRequest(request: Electron.OnBeforeRequestListenerDetails, devOrigin?: string) {
  let target: URL;
  try {
    target = new URL(request.url);
  } catch {
    return false;
  }
  if (UI_SCHEMES.has(target.protocol)) return true;
  if (!devOrigin || target.username || target.password) return false;
  if (target.protocol === 'http:' || target.protocol === 'https:')
    return target.origin === devOrigin;
  // Vite uses the dev server's own origin with the corresponding WebSocket scheme.
  return (
    request.resourceType === 'webSocket' &&
    (target.protocol === 'ws:' || target.protocol === 'wss:') &&
    target.origin === devOrigin.replace(/^http/, 'ws')
  );
}

interface PermissionSource {
  isMainFrame: boolean;
  requestingUrl?: string;
  securityOrigin?: string;
}

// Electron supplies canonical URLs. Node's URL.origin is "null" for the custom app: scheme.
function belongsTo(url: string | undefined, origin: string) {
  return url === origin || url?.startsWith(origin + '/') === true;
}

function allowed(
  origin: string,
  permission: string,
  source: PermissionSource,
  audioOnly: boolean,
): boolean {
  if (!source.isMainFrame || !belongsTo(source.requestingUrl, origin)) return false;
  if (source.securityOrigin !== undefined && !belongsTo(source.securityOrigin, origin))
    return false;
  if (permission === 'clipboard-sanitized-write') return true;
  return permission === 'media' && origin === APP_ORIGIN && audioOnly;
}

/** L03 §5.8. Native window controls do not need Chromium's fullscreen permission. */
export function hardenSessions(devServerUrl?: string): void {
  const devOrigin = devServerUrl ? new URL(devServerUrl).origin : undefined;
  const origin = devOrigin ?? APP_ORIGIN;
  const ui = session.defaultSession;
  ui.webRequest.onBeforeRequest((request, reply) => {
    reply({ cancel: !allowRequest(request, devOrigin) });
  });
  ui.setPermissionRequestHandler((_wc, permission, callback, details) => {
    const media = 'mediaTypes' in details ? details.mediaTypes : undefined;
    callback(allowed(origin, permission, details, media?.length === 1 && media[0] === 'audio'));
  });
  ui.setPermissionCheckHandler((contents, permission, requestingOrigin, details) => {
    if (!contents || !belongsTo(requestingOrigin, origin)) return false;
    // Electron 45 can provide the same embedding origin even for a main-frame check.
    if (details.embeddingOrigin !== undefined && !belongsTo(details.embeddingOrigin, origin))
      return false;
    return allowed(origin, permission, details, details.mediaType === 'audio');
  });
  ui.setDevicePermissionHandler(() => false);
  ui.setDisplayMediaRequestHandler((_request, callback) => callback(null));
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
}
