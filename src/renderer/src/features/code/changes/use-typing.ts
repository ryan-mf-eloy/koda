import { useEffect, useRef, useState } from 'react';

/**
 * Types `text` out chunk by chunk through `onChange`, like a model streaming a reply.
 * Returns `typing` and a `start(text)` function; unmounting stops it.
 */
export function useTyping(onChange: (value: string) => void) {
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [typing, setTyping] = useState(false);

  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );

  const start = (text: string, reduced: boolean) => {
    if (timer.current) clearInterval(timer.current);
    if (reduced) {
      onChange(text);
      return;
    }
    let shown = 0;
    setTyping(true);
    timer.current = setInterval(() => {
      shown = Math.min(text.length, shown + 3 + Math.floor(Math.random() * 4));
      onChange(text.slice(0, shown));
      if (shown >= text.length && timer.current) {
        clearInterval(timer.current);
        timer.current = null;
        setTyping(false);
      }
    }, 24);
  };

  return { typing, start };
}
