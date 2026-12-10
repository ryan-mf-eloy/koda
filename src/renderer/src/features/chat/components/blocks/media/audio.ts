/** Seconds → "m:ss" (or "h:mm:ss" past an hour). */
export function formatAudioTime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = String(s % 60).padStart(2, '0');
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}

export const SPEEDS = [1, 1.5, 2] as const;
export type Speed = (typeof SPEEDS)[number];

export function nextSpeed(speed: Speed): Speed {
  return SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
}

/** Number of waveform bars at or before the playhead. */
export function playedBars(bars: number, position: number, duration: number): number {
  if (duration <= 0) return 0;
  return Math.round((Math.min(position, duration) / duration) * bars);
}
