import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { useTabs } from '@/shared/layout';

/** Keeps the active tab pointed at the current route. */
export function useTabSync() {
  const { pathname } = useLocation();
  const syncActive = useTabs((state) => state.syncActive);

  useEffect(() => {
    syncActive(pathname);
  }, [pathname, syncActive]);
}
