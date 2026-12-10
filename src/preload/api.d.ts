/** Typed surface exposed by the preload script. Grows in the logic phase. */
export interface KodaBridge {
  platform: string;
}

declare global {
  interface Window {
    /** Undefined when the renderer runs as a plain web app. */
    koda?: KodaBridge;
  }
}
