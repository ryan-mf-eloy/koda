import { useEffect, useMemo } from 'react';
import type { AgentTemplate } from '@/domain';
import type { Resource } from '@/services';
import { useTemplatesStore } from './templates-store';

/** The user's saved templates, newest first; loads them on first use. */
export function useTemplates(): Resource<AgentTemplate[]> {
  const status = useTemplatesStore((state) => state.status);
  const templates = useTemplatesStore((state) => state.templates);
  const load = useTemplatesStore((state) => state.load);
  useEffect(() => {
    void load();
  }, [load]);
  return useMemo<Resource<AgentTemplate[]>>(
    () =>
      status === 'ready'
        ? { status: 'ready', data: templates, error: undefined }
        : { status: 'loading', data: undefined, error: undefined },
    [status, templates],
  );
}
