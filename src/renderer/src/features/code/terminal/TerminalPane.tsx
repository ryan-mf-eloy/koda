import { Eraser, Pencil, RotateCcw, Square } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ConfirmDialog, Dialog, IconButton, Input } from '@/design-system/primitives';
import { useRemoteHost } from '@/features/hosts';
import { useCommand } from '@/services';
import { useNow } from '@/shared/live';
import type { TerminalView } from '@/services/code';
import { useEndInputGrant } from '../hooks/use-end-input-grant';
import { useRestartTerminal } from '../hooks/use-restart-terminal';
import { CommandError } from '../shared/CommandError';
import { TerminalViewport } from './TerminalViewport';

interface PaneProps {
  session: TerminalView;
  active: boolean;
  refresh: () => Promise<void>;
}

function RemoteInput({ session, refresh }: Pick<PaneProps, 'session' | 'refresh'>) {
  const { t } = useTranslation('code');
  const end = useEndInputGrant();
  const now = useNow();
  const grants = session.remoteInput?.filter((grant) => Date.parse(grant.until) > now);
  if (!grants?.length) return null;
  async function stop() {
    if (await end?.run({ terminalId: session.id })) void refresh();
  }
  return (
    <div className="border-b border-line bg-inset px-3 py-2">
      <div
        className="flex flex-wrap items-center justify-between gap-2 text-xs text-warning"
        role="status"
      >
        {t('terminal.remote', { devices: grants.map((g) => g.deviceName).join(', ') })}
        <Button
          size="sm"
          disabled={!end}
          loading={end?.state === 'pending'}
          onClick={() => void stop()}
        >
          {t('terminal.stop')}
        </Button>
      </div>
      <CommandError error={end?.error} />
    </div>
  );
}

function StopTerminal({
  name,
  disabled,
  stop,
}: {
  name: string;
  disabled: boolean;
  stop: () => Promise<void>;
}) {
  const { t } = useTranslation('code');
  const [open, ask] = useState(false);
  return (
    <>
      <IconButton
        size="sm"
        label={t('terminal.kill')}
        disabled={disabled}
        onClick={() => ask(true)}
      >
        <Square strokeWidth={1.75} />
      </IconButton>
      <ConfirmDialog
        open={open}
        onOpenChange={ask}
        title={t('terminal.kill')}
        description={t('terminal.endWarning', { name })}
        confirmLabel={t('terminal.kill')}
        cancelLabel={t('common:actions.cancel')}
        onConfirm={stop}
      />
    </>
  );
}

function TerminalActions({
  session,
  refresh,
  clear,
  reattach,
}: {
  session: TerminalView;
  refresh: () => Promise<void>;
  clear: () => void;
  reattach: () => void;
}) {
  const { t } = useTranslation('code');
  const reconnecting = session.state === 'lost' || session.state === 'reattaching';
  const host = useRemoteHost(session.hostId);
  const [title, edit] = useState<string>();
  const rename = useCommand('code.renameTerminal');
  const kill = useCommand('code.killTerminal');
  const restart = useRestartTerminal();
  const busy = [rename, kill, restart].some((command) => command?.state === 'pending');
  const { id } = session;
  async function save() {
    if (!title?.trim() || busy) return;
    const result = await rename.run({ id, title: title.trim() });
    if (result?.ok) edit(undefined);
  }
  async function restartShell() {
    if (session.kind !== 'user' || session.state !== 'exited' || busy) return;
    const next = await restart?.run({ id });
    if (!next) return;
    if (next.generation === undefined) reattach();
    void refresh();
  }
  return (
    <>
      <div className="flex items-center gap-1 border-b border-line px-2 py-1 text-xs text-fg-muted">
        <span className="min-w-0 flex-1 truncate">{session.title}</span>
        {host ? (
          <span className="max-w-40 truncate">{t('terminal.on', { name: host.name })}</span>
        ) : null}
        <span className="max-w-60 truncate" role="status">
          {reconnecting && host
            ? t('terminal.reconnectHost', { name: host.name })
            : t(`terminal.state.${session.state}`)}
        </span>
        <IconButton size="sm" label={t('terminal.clear')} onClick={clear}>
          <Eraser strokeWidth={1.75} />
        </IconButton>
        {session.kind !== 'signin' && (
          <IconButton
            size="sm"
            label={t('terminal.rename')}
            disabled={busy}
            onClick={() => edit(session.title)}
          >
            <Pencil strokeWidth={1.75} />
          </IconButton>
        )}
        {session.state !== 'exited' && (
          <StopTerminal
            key={[id, session.state, session.generation].join(':')}
            name={session.title}
            disabled={busy}
            stop={async () => {
              if (await kill.run({ id })) void refresh();
            }}
          />
        )}
        {session.state === 'exited' && session.kind === 'user' && (
          <IconButton
            size="sm"
            label={t('terminal.restart')}
            disabled={busy || !restart}
            onClick={() => void restartShell()}
          >
            <RotateCcw strokeWidth={1.75} />
          </IconButton>
        )}
      </div>
      <CommandError error={kill.error ?? restart?.error} />
      <Dialog
        open={title !== undefined}
        onOpenChange={(open) => {
          if (!open && !busy) edit(undefined);
        }}
        title={t('terminal.rename')}
        closeLabel={t('common:actions.close')}
      >
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <Input
            aria-label={t('terminal.rename')}
            value={title ?? ''}
            maxLength={256}
            onChange={(event) => edit(event.target.value)}
            disabled={busy}
          />
          <CommandError error={rename.error} />
          <Button type="submit" disabled={!title?.trim()} loading={busy}>
            {t('common:actions.save')}
          </Button>
        </form>
      </Dialog>
    </>
  );
}

export function TerminalPane({ session, active, refresh }: PaneProps) {
  const [clear, setClear] = useState(0);
  const [revision, reattach] = useState(0);
  return (
    <section aria-label={session.title} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <TerminalActions
        session={session}
        refresh={refresh}
        clear={() => setClear((n) => n + 1)}
        reattach={() => reattach((n) => n + 1)}
      />
      {!!session.remoteInput?.length && <RemoteInput session={session} refresh={refresh} />}
      <TerminalViewport
        key={session.id + ':' + (session.generation ?? revision)}
        session={session}
        active={active}
        clear={clear}
        refresh={refresh}
      />
    </section>
  );
}

export function useCloseTerminal(sessions: readonly TerminalView[]) {
  const { t } = useTranslation('code');
  const command = useCommand('code.closeTerminal');
  const [selection, select] = useState<{ session: TerminalView; done: () => void }>();
  async function close(session: TerminalView, done: () => void) {
    if (command.state === 'pending') return;
    if ((await command.run({ id: session.id }))?.ok) done();
  }
  function request(session: TerminalView, done: () => void) {
    if (session.state === 'exited') void close(session, done);
    else select({ session, done });
  }
  const current = sessions.find(
    (row) =>
      row.id === selection?.session.id &&
      row.state === selection.session.state &&
      row.generation === selection.session.generation,
  );
  // The Core sends no generation for a first shell or a starting one, so its state counts too.
  if (selection && !current) select(undefined);
  const dialog = (
    <ConfirmDialog
      open={!!current}
      onOpenChange={(open) => {
        if (!open) select(undefined);
      }}
      title={t('terminal.close', { name: selection?.session.title })}
      description={t('terminal.endWarning', { name: selection?.session.title })}
      confirmLabel={t('common:actions.close')}
      cancelLabel={t('common:actions.cancel')}
      onConfirm={async () => {
        if (current && selection) await close(current, selection.done);
      }}
    />
  );
  return { request, dialog, error: command.error, pending: command.state === 'pending' };
}
