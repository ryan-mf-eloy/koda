import { CloudOff, RefreshCw, Unplug } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import { translateMessage } from '@/shared/i18n/translate-message';
import { useChat } from '../chat-context';
import { connectHost, reattachMirror, useChatStore } from '../model';

const ICONS: Record<'behind' | 'away' | 'detached' | 'removed', ReactNode> = {
  behind: <RefreshCw strokeWidth={1.75} className="size-3.5" />,
  away: <CloudOff strokeWidth={1.75} className="size-3.5" />,
  detached: <Unplug strokeWidth={1.75} className="size-3.5" />,
  removed: <Unplug strokeWidth={1.75} className="size-3.5" />,
};

/**
 * A conversation on a host is shown from a copy. The line says when the copy is not all there is
 * (L24b §9), and offers the way on: to connect, or to go on from the copy after a cut.
 */
export function HostMirrorBanner() {
  const { t } = useTranslation('chat');
  const { conversation, hostLink } = useChat();
  const [busy, setBusy] = useState(false);
  // Before the host has shown anything there is no copy that could be old.
  const copied = useChatStore((state) =>
    Boolean(state.chats[conversation.id]?.messages.some((message) => !message.pending)),
  );
  if (!hostLink || hostLink.phase === 'live' || !copied) return null;
  const { phase, name, hostId, error } = hostLink;
  const act = (work: Promise<unknown>) => {
    setBusy(true);
    void work.finally(() => setBusy(false));
  };

  return (
    <div className="flex min-h-9 shrink-0 items-center gap-2 border-b border-line bg-surface py-1 pr-3 pl-5 text-sm">
      <span aria-hidden className={phase === 'behind' ? 'text-fg-muted' : 'text-warning'}>
        {ICONS[phase]}
      </span>
      <p role="status" className="min-w-0 flex-1 text-fg-secondary">
        {t(`host.${phase}`, { host: name })}
        {phase === 'away' && error ? ` ${translateMessage(error)}` : ''}
      </p>
      {phase === 'away' ? (
        <Button size="sm" loading={busy} onClick={() => act(connectHost(hostId))}>
          {t('host.connect')}
        </Button>
      ) : null}
      {phase === 'detached' ? (
        <Button size="sm" loading={busy} onClick={() => act(reattachMirror(conversation.id))}>
          {t('host.continue')}
        </Button>
      ) : null}
    </div>
  );
}
