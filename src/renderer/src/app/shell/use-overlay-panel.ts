import { useEffect, useRef } from 'react';
import { useLayout } from '@/shared/layout';

/**
 * When the window gets narrow enough for the right panel to float over the page, start with it
 * closed so it never covers the page uninvited; restore the docked state when the window widens.
 */
export function useOverlayPanel(overlay: boolean): void {
  const restore = useRef<boolean | null>(null);
  useEffect(() => {
    const { rightPanelOpen, setRightPanelOpen } = useLayout.getState();
    if (overlay) {
      restore.current = rightPanelOpen;
      if (rightPanelOpen) setRightPanelOpen(false);
    } else if (restore.current !== null) {
      setRightPanelOpen(restore.current);
      restore.current = null;
    }
  }, [overlay]);
}
