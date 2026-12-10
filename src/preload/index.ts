import { contextBridge } from 'electron';
import type { KodaBridge } from './api';

const bridge: KodaBridge = { platform: process.platform };

contextBridge.exposeInMainWorld('koda', bridge);
