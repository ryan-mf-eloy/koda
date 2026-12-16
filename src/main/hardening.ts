import { app, session } from 'electron';
import { APP_ORIGIN } from './protocol';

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
  const origin = devServerUrl ? new URL(devServerUrl).origin : APP_ORIGIN;
  const ui = session.defaultSession;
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
