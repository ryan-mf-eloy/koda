import { useMemo } from 'react';
import type { Agent } from '@/domain';
import { services, useResource, type Resource } from '@/services';
import { mergeAgents, useAgentsStore } from './agents-store';

/** All agents (served + local changes). */
export function useAgentList(): Resource<Agent[]> {
  const resource = useResource(() => services.agents.list(), []);
  const created = useAgentsStore((state) => state.created);
  const saved = useAgentsStore((state) => state.saved);
  const removed = useAgentsStore((state) => state.removed);
  return useMemo(() => {
    if (resource.status !== 'ready') return resource;
    return { ...resource, data: mergeAgents(resource.data, { created, saved, removed }) };
  }, [resource, created, saved, removed]);
}

/** One agent by id; `data` is undefined when it does not exist. */
export function useAgent(id: string): Resource<Agent | undefined> {
  const list = useAgentList();
  return useMemo(() => {
    if (list.status !== 'ready') return list;
    return { ...list, data: list.data.find((agent) => agent.id === id) };
  }, [list, id]);
}
