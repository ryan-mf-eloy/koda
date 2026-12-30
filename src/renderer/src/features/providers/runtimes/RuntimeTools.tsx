import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import { pickGrants, runCommand, useDataLayer } from '@/services';
import { family, needsReview, targetOf, usable, type Installation } from './installations';
import type { useRuntimeAction } from './use-runtime-action';

interface RuntimeToolsProps {
  entry: Installation;
  action: ReturnType<typeof useRuntimeAction>;
  away: boolean;
  onChanged: () => void;
  onTerminal?: (id: string) => void;
  onOpen: (dialog: 'trust' | 'add') => void;
}

export function RuntimeTools({
  entry,
  action,
  away,
  onChanged,
  onTerminal,
  onOpen,
}: RuntimeToolsProps) {
  const { t } = useTranslation('providers');
  const { run } = action;
  const pending = action.pending || away;
  const layer = useDataLayer();
  const { kind, acpAgent: review } = entry;
  const custom = family(kind) === 'acp';
  const host = targetOf(entry.hostId);
  const needsTrust = needsReview(entry);
  const detect = () => run(() => runCommand('runtimes.detect', { kind, ...host }), onChanged);
  const pick = () =>
    run(async () => {
      const [path] = await pickGrants(layer, { kind: 'file' });
      if (path) await runCommand('runtimes.setPath', { kind, path });
    }, onChanged);
  const openInstaller = () =>
    run(
      () => runCommand('runtimes.openInstaller', { ...host, kind }),
      (result) => onTerminal?.(result.terminalId),
    );
  return (
    <div className="flex flex-wrap gap-1">
      {review && needsTrust && (
        <Button size="sm" variant="secondary" onClick={() => onOpen('trust')}>
          {t('runtime.review')}
        </Button>
      )}
      {!needsTrust && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => void detect()}>
          {t('runtime.detect')}
        </Button>
      )}
      {entry.installable && !needsTrust && (
        <Button
          size="sm"
          variant="secondary"
          disabled={!onTerminal || pending}
          onClick={() => void openInstaller()}
        >
          {t('runtime.install')}
        </Button>
      )}
      {!custom && !host.hostId && (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => void pick()}>
          {t('runtime.choose')}
        </Button>
      )}
      {usable(entry) && (
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => onOpen('add')}>
          {t('runtime.addLogin')}
        </Button>
      )}
    </div>
  );
}
