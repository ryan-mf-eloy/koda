import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, type HostView } from '@/services';

/** The id of the computer that runs Koda (L24b §2.1). It is always the first host. */
export const LOCAL_HOST = 'hst_local';

/**
 * Every host, the archived and the ones made from `~/.ssh/config` too: a row of the past still
 * needs its name. `hosts` holds only those that work can be sent to.
 */
export function useHosts() {
  const query = useQuery('hosts.list', { includeArchived: true, includeHidden: true });
  const all = query.data;
  const hosts = useMemo(() => all?.filter((host) => !host.archivedAt && !host.hidden), [all]);
  return { query, all, hosts };
}

/** The name of a host. An id is never shown: a host that is gone has no name to show. */
export function useHostName(): (id: string | null | undefined) => string {
  const { t } = useTranslation('hosts');
  const { all } = useHosts();
  return (id) => {
    if (!id || id === LOCAL_HOST) return t('thisComputer');
    return all?.find((host) => host.id === id)?.name ?? t('unknown');
  };
}

/** The host of a remote thing, and nothing for what is on this computer. */
export function useRemoteHost(id: string | null | undefined): HostView | undefined {
  const { all } = useHosts();
  return id && id !== LOCAL_HOST ? all?.find((host) => host.id === id) : undefined;
}
