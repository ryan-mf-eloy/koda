import { createContext, useContext, useState } from 'react';
import { ConfirmDialog } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { useBlocksT } from '../use-blocks-t';
import { RemoteImagePlaceholder } from './RemoteImagePlaceholder';
import { alwaysLoadHost, loadOnce, proxyUrl, useRemoteImages } from './remote-images';

/**
 * Whether the run that wrote the content is known to be clean (L09 taint). In a tainted run even an
 * allow-listed image needs a click (L03 §5.10). `ConversationTaint` provides it from the newest
 * run's `sessionTaint`; where it is absent the value is "unknown", which counts as tainted: an
 * image loads without a click only where the content is known clean.
 */
export const ImageTaintContext = createContext<'unknown' | 'clean' | 'tainted'>('unknown');

export interface RemoteImageProps {
  remote: { url: string; host: string };
  alt?: string;
  variant?: 'tile' | 'thumb';
  className?: string;
}

/**
 * A remote image the Core did not load (L03 §5.10): the click-to-load placeholder, then the image
 * through `koda-img://proxy/<base64url(url)>`. **Load once** asks `media.allowOnce` for a token;
 * **Always load from this host** confirms that it covers the whole host, then `media.addHost`. A
 * host the person allowed in this window loads without a click, except in a run that is not known
 * clean. An image the proxy refuses (403, 502) shows the placeholder again.
 */
export function RemoteImage({ remote, alt, variant = 'tile', className }: RemoteImageProps) {
  const { t } = useBlocksT();
  const taint = useContext(ImageTaintContext);
  const token = useRemoteImages((state) => state.tokens[remote.url]);
  const direct = useRemoteImages((state) => state.direct[remote.url]);
  const hostAllowed = useRemoteImages((state) => state.hosts[remote.host]);
  const failed = useRemoteImages((state) => state.failed[remote.url]);
  const markFailed = useRemoteImages((state) => state.markFailed);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const allowed = token !== undefined || direct || (hostAllowed && taint === 'clean');
  if (allowed && !failed) {
    return (
      <img
        src={proxyUrl(remote.url, token)}
        alt={alt ?? ''}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => markFailed(remote.url)}
        className={cn('object-cover', className)}
      />
    );
  }

  const once = () => {
    setBusy(true);
    void loadOnce(remote.url).finally(() => setBusy(false));
  };

  return (
    <>
      <RemoteImagePlaceholder
        remote={remote}
        alt={alt}
        variant={variant}
        className={className}
        busy={busy}
        failed={Boolean(failed)}
        onLoadOnce={once}
        onAlwaysLoad={() => setConfirming(true)}
      />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('remoteImage.alwaysTitle', { host: remote.host })}
        description={t('remoteImage.alwaysBody', { host: remote.host })}
        confirmLabel={t('remoteImage.alwaysConfirm')}
        cancelLabel={t('remoteImage.cancel')}
        tone="neutral"
        onConfirm={async () => {
          await alwaysLoadHost(remote.host, remote.url);
        }}
      />
    </>
  );
}
