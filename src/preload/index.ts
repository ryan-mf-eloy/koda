import { contextBridge, ipcRenderer } from 'electron';
import {
  CORE_PORT_CHANNEL,
  CORE_PORT_REQUEST_CHANNEL,
  QUIT_REQUEST_CHANNEL,
  type CorePortMessage,
} from '@koda/contracts/desktop-ipc';
import type { KodaBridge } from './api';

/**
 * Hands the Core MessagePort to the page (L01 §3.1 step 4). Ports cannot cross `contextBridge`,
 * so they are forwarded with `window.postMessage` to the page's own origin.
 */
ipcRenderer.on(CORE_PORT_CHANNEL, (event, meta: CorePortMessage) => {
  const message: CorePortMessage = {
    type: CORE_PORT_CHANNEL,
    clientId: meta.clientId,
    coreEpoch: meta.coreEpoch,
  };
  window.postMessage(message, window.location.origin, event.ports);
});

const bridge: KodaBridge = {
  platform: process.platform,
  requestPort: () => ipcRenderer.send(CORE_PORT_REQUEST_CHANNEL),
  quit: () => ipcRenderer.send(QUIT_REQUEST_CHANNEL),
};

contextBridge.exposeInMainWorld('koda', bridge);
