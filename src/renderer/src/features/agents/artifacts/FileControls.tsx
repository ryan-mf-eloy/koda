import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, Input, Field, toast } from '@/design-system/primitives';
import { runCommand } from '@/services';

export function FileControls({ agentId }: { agentId: string }) {
  const { t } = useTranslation('agents');
  const [path, set] = useState('');
  const [open, show] = useState(false);
  async function track() {
    try {
      await runCommand('artifacts.track', { agentId, path });
      show(false);
      set('');
    } catch {
      toast({ tone: 'danger', title: t('library.unavailable') });
    }
  }
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() =>
          void runCommand('artifacts.rescan', { agentId })
            .then((result) => toast({ title: t('files.scanned', result) }))
            .catch(() => undefined)
        }
      >
        {t('files.rescan')}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => show(true)}>
        {t('files.track')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={show}
        title={t('files.track')}
        closeLabel={t('common:actions.close')}
        footer={
          <Button disabled={!path.trim()} onClick={track}>
            {t('files.track')}
          </Button>
        }
      >
        <Field label={t('files.path')}>
          <Input value={path} onChange={(e) => set(e.target.value)} />
        </Field>
      </Dialog>
    </>
  );
}
