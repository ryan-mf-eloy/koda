import { useCallback, useEffect, useState } from 'react';
import {
  applyStatusItem,
  newCommandKey,
  runCommand,
  useStream,
  type StatusSnapshotEntity,
  type StatusWatchItem,
  type StreamFrame,
} from '@/services';
import { useStatusFocus } from './use-status-focus';

/**
 * The status snapshot of the Core (L22 §3.2): `status.watch` sends a full snapshot, then patches
 * of whole fields, and the window tells the Core when it is hidden or unfocused so a window
 * nobody looks at costs nothing. `undefined` until the first snapshot arrives (or when the Core
 * serves none): the bar then shows nothing instead of numbers it does not have.
 */
export function useStatusWatch(): StatusSnapshotEntity | undefined {
  const [entity, setEntity] = useState<StatusSnapshotEntity>();
  // One id per window, so the Core can tell this window's visibility from another's.
  const [clientId] = useState(() => `win_${newCommandKey()}`);

  const onFrame = useCallback((frame: StreamFrame) => {
    if (frame.type !== 'snapshot') return;
    setEntity((current) => applyStatusItem(current, frame.value as StatusWatchItem));
  }, []);
  // The key of the stream is stable; `visible` and `focused` are replaced with the state of the
  // window each time the stream opens or re-opens (`windowStateOf`).
  useStream('status.watch', { clientId, visible: true, focused: true }, onFrame);
  useStatusFocus(clientId);

  useEffect(() => {
    const tell = () =>
      void runCommand('status.setVisibility', {
        clientId,
        visible: !document.hidden,
        focused: document.hasFocus(),
      }).catch(() => {});
    document.addEventListener('visibilitychange', tell);
    window.addEventListener('focus', tell);
    window.addEventListener('blur', tell);
    return () => {
      document.removeEventListener('visibilitychange', tell);
      window.removeEventListener('focus', tell);
      window.removeEventListener('blur', tell);
    };
  }, [clientId]);

  return entity;
}
