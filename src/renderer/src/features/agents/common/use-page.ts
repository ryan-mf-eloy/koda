import { usePagedQuery, useQuery, type InputOf, type QueryPath } from '@/services';
export function usePage<P extends QueryPath>(path: P, input: InputOf<P>) {
  const page = usePagedQuery(path, input);
  // The paged hook has no retry method. Both hooks address the same cache entry.
  const { refetch } = useQuery(path, input, { enabled: false });
  return {
    ...page,
    refetch,
    failed: !!page.error || page.status === 'error' || page.status === 'unavailable',
  };
}
