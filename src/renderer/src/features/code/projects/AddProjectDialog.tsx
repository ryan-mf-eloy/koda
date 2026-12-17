import { FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button, Dialog, Field, Input, SegmentedControl } from '@/design-system/primitives';
import { legacyEntityId, pickGrants, useCommand, useDataLayer } from '@/services';
import { translateMessage } from '@/shared/i18n/translate-message';

export function AddProjectDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('code');
  const layer = useDataLayer();
  const navigate = useNavigate();
  const [kind, setKind] = useState<'open' | 'clone'>('open');
  const [url, setUrl] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [failed, setFailed] = useState(false);
  const add = useCommand('code.addProject');
  const busy = choosing || add.state === 'pending';
  const clone = kind === 'clone';
  async function submit() {
    if (busy) return;
    setChoosing(true);
    setFailed(false);
    try {
      const [path] = await pickGrants(layer, { kind: 'directory' });
      if (!path) return;
      const repo = await add.run(clone ? { cloneUrl: url.trim(), into: path } : { path });
      if (!repo) return;
      onClose();
      void navigate('/code/' + legacyEntityId(repo.id));
    } catch {
      setFailed(true);
    } finally {
      setChoosing(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      title={t('projects.add')}
      size="sm"
      closeLabel={t('common:actions.close')}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <SegmentedControl
          value={kind}
          onValueChange={setKind}
          aria-label={t('projects.add')}
          options={[
            { value: 'open', label: t('projects.open') },
            { value: 'clone', label: t('projects.clone') },
          ]}
        />
        {clone && (
          <Field label={t('projects.url')} hint={t('projects.noCredentials')}>
            <Input
              autoComplete="off"
              spellCheck={false}
              maxLength={8192}
              required
              value={url}
              disabled={busy}
              onChange={(e) => setUrl(e.target.value)}
            />
          </Field>
        )}
        {add.error && (
          <p className="text-sm text-danger" role="alert">
            {translateMessage(add.error.messageRef)}
          </p>
        )}
        {failed && <p role="alert">{t('load.failed')}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" disabled={busy} variant="ghost" onClick={onClose}>
            {t('common:actions.cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            icon={<FolderOpen strokeWidth={1.75} />}
            disabled={layer.target === 'pwa' || (clone && !url.trim())}
          >
            {t(clone ? 'projects.destination' : 'projects.choose')}
          </Button>
        </div>
        {layer.target === 'pwa' && <p className="text-xs text-fg-muted">{t('projects.desktop')}</p>}
      </form>
    </Dialog>
  );
}
