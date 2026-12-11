/** Typed surface exposed by the preload script (`window.koda`). */
export interface KodaBridge {
  platform: string;
  /**
   * Asks main for a MessagePort to the Core. The port arrives as a window `message` event with
   * `data.type === 'koda:core-port'`; a new one arrives after every Core restart.
   */
  requestPort(): void;
}

declare global {
  interface Window {
    /** Undefined when the renderer runs as a plain web app. */
    koda?: KodaBridge;
  }
}
