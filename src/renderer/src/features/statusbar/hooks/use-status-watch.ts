import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyStatusItem,
  newCommandKey,
  runCommand,
  useConnection,
  useStream,
  type StatusSnapshotEntity,
  type StatusWatchItem,
  type StreamFrame,
} from '@/services';
import { useBarPace } from './use-bar-pace';
import { useStatusFocus } from './use-status-focus';

export interface StatusWatch {
  /** `undefined` until the first snapshot: the bar shows nothing it does not have. */
  status: StatusSnapshotEntity | undefined;
  /** The time the bar shows, which moves with the values. */
  now: number;
  /** False while the Core does not answer: the last values stay, dimmed (L22 §6). */
  live: boolean;
  memoryOpen: boolean;
  /** Asks for a sample every 2 s while the Memory popover is open (L22 §4.1). */
  setMemoryOpen: (open: boolean) => void;
}

/**
 * The status snapshot of the Core (L22 §3.2): `status.watch` sends a full snapshot, then patches
 * of whole fields, and the window tells the Core when it is hidden or unfocused so a window
 * nobody looks at costs nothing.
 */
export function useStatusWatch(): StatusWatch {
  const { value: status, now, update } = useBarPace<StatusSnapshotEntity>();
  const [memoryOpen, setOpen] = useState(false);
  // One id per window, so the Core can tell this window's visibility from another's.
  const [clientId] = useState(() => `win_${newCommandKey()}`);
  const detail = useRef<'memory' | null>(null);
  const reopened = useRef(() => {});
  const live = useConnection().state === 'ready';

  const onFrame = useCallback(
    (frame: StreamFrame) => {
      if (frame.type !== 'snapshot') return;
      const item = frame.value as StatusWatchItem;
      update((current) => applyStatusItem(current, item));
      // A stream that opened again does not know that the popover is open.
      if ('full' in item && detail.current) reopened.current();
    },
    [update],
  );
  // The key of the stream is stable; `visible`, `focused` and `focus` are replaced with the state of the
  // window each time the stream opens or re-opens (`windowStateOf`).
  useStream('status.watch', { clientId, visible: true, focused: true }, onFrame);
  useStatusFocus(clientId, live);

  const tell = useCallback(
    () =>
      void runCommand('status.setVisibility', {
        clientId,
        visible: !document.hidden,
        focused: document.hasFocus(),
        detail: detail.current,
      }).catch(() => {}),
    [clientId],
  );
  const setMemoryOpen = useCallback(
    (open: boolean) => {
      setOpen(open);
      detail.current = open ? 'memory' : null;
      tell();
    },
    [tell],
  );

  useEffect(() => {
    document.addEventListener('visibilitychange', tell);
    window.addEventListener('focus', tell);
    window.addEventListener('blur', tell);
    return () => {
      document.removeEventListener('visibilitychange', tell);
      window.removeEventListener('focus', tell);
      window.removeEventListener('blur', tell);
    };
  }, [tell]);
  useEffect(() => {
    reopened.current = tell;
  }, [tell]);

  return { status, now, live, memoryOpen, setMemoryOpen };
}
