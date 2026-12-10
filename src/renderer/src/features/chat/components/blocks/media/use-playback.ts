import { useEffect, useState } from 'react';

const TICK_MS = 100;

export interface Playback {
  /** Playing and not at the end. */
  playing: boolean;
  position: number;
  ended: boolean;
  /** Play, pause, or replay from the start once ended. */
  toggle: () => void;
  seek: (seconds: number) => void;
}

/**
 * A simulated media clock (this phase has no real media): advances `position` while playing,
 * at `speed`, and stops at `duration`. `autoPlay` starts it playing.
 */
export function usePlayback(duration: number, speed = 1, autoPlay = false): Playback {
  const [running, setRunning] = useState(autoPlay);
  const [position, setPosition] = useState(0);
  const ended = position >= duration;
  const playing = running && !ended;

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setPosition((value) => Math.min(duration, value + (TICK_MS / 1000) * speed));
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [playing, duration, speed]);

  return {
    playing,
    position,
    ended,
    toggle: () => {
      if (ended) {
        setPosition(0);
        setRunning(true);
        return;
      }
      setRunning(!playing);
    },
    seek: (seconds) => setPosition(Math.max(0, Math.min(duration, seconds))),
  };
}
