import { useEffect, useState } from 'react';
import { useDataLayer } from './data/hooks';
import { parseBlobRef, resolveBlobUrl } from './transfer-urls';

type BlobUrlState =
  { status: 'idle' | 'loading' | 'error'; url?: undefined } | { status: 'ready'; url: string };
/** Object URLs are pooled per data layer. Changing the request hides stale bytes immediately. */
export function useBlobUrl(ref?: string | null): BlobUrlState {
  const layer = useDataLayer();
  const [loaded, setLoaded] = useState<{
    source: string;
    result: BlobUrlState;
    layer: typeof layer;
  }>();
  useEffect(() => {
    if (!ref) return;
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.resolve()
      .then(() => resolveBlobUrl(layer, parseBlobRef(ref), { signal }))
      .then(
        ({ url }) => {
          if (!signal.aborted) setLoaded({ source: ref, layer, result: { status: 'ready', url } });
        },
        () => {
          if (!signal.aborted) setLoaded({ source: ref, layer, result: { status: 'error' } });
        },
      );
    return () => controller.abort();
  }, [layer, ref]);
  if (!ref) return { status: 'idle' };
  if (loaded?.source === ref && loaded.layer === layer) return loaded.result;
  return { status: 'loading' };
}
