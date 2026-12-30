/** One picture of a page or of the screen. It lives in the view that shows it and nowhere else. */
export interface Picture {
  /** Null for a viewer that is not the first of a take-over (R4452). */
  jpeg: string | null;
  at: string;
  widthPx: number;
  heightPx: number;
}

const size = (value: unknown): value is number => typeof value === 'number' && value > 0;

/** The newest picture of a frame of the stream, or undefined when it holds none. */
export function newestPicture(items: readonly unknown[]): Picture | undefined {
  const last = items.at(-1);
  if (typeof last !== 'object' || last === null) return undefined;
  const { jpeg, at, widthPx, heightPx } = last as Partial<Record<keyof Picture, unknown>>;
  if (jpeg !== null && typeof jpeg !== 'string') return undefined;
  if (typeof at !== 'string' || !size(widthPx) || !size(heightPx)) return undefined;
  return { jpeg, at, widthPx, heightPx };
}
