import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Checkbox, Field, Input, RadioGroup, Select } from '@/design-system/primitives';
import type { HostDetailView } from '@/services';
import { LOCAL_HOST, useHosts } from '../hooks/use-hosts';
import { MAX_CONCURRENCY } from '../lib/draft';
import { EnvFields } from './EnvFields';
import { FolderBrowser } from './FolderBrowser';
import type { FieldsProps } from './SignInFields';

const DIRECT = '-';

/** The way through another host and what applies to the work on this one. */
export function WorkFields({
  draft,
  errors,
  host,
  onChange,
}: Omit<FieldsProps, 'stored'> & { host: HostDetailView | undefined }) {
  const { t } = useTranslation('hosts');
  const { hosts } = useHosts();
  const [browsing, setBrowsing] = useState(false);
  const others = hosts?.filter(({ id }) => id !== LOCAL_HOST && id !== host?.id) ?? [];
  const online = host?.status === 'online';
  return (
    <div className="flex flex-col gap-3">
      {others.length > 0 || draft.jumpHostId ? (
        <Field label={t('form.jump')} hint={t('form.jumpHint')}>
          <Select
            value={draft.jumpHostId || DIRECT}
            onValueChange={(id) => onChange({ jumpHostId: id === DIRECT ? '' : id })}
            options={[
              { value: DIRECT, label: t('form.jumpNone') },
              ...others.map(({ id, name }) => ({ value: id as string, label: name })),
              ...(draft.jumpHostId && !others.some(({ id }) => id === draft.jumpHostId)
                ? [{ value: draft.jumpHostId, label: t('unknown') }]
                : []),
            ]}
          />
        </Field>
      ) : null}
      <div className="flex flex-col gap-2">
        <Field
          label={t('form.defaultDir')}
          hint={t(online ? 'form.defaultDirHint' : 'form.defaultDirOffline')}
          error={errors.includes('defaultDir') ? t('invalid.defaultDir') : undefined}
        >
          <Input
            autoComplete="off"
            spellCheck={false}
            placeholder="~/projects"
            className="font-mono text-xs"
            value={draft.defaultDir}
            onChange={(event) => onChange({ defaultDir: event.target.value })}
          />
        </Field>
        {online ? (
          <Button
            size="sm"
            variant="secondary"
            className="self-start"
            aria-expanded={browsing}
            onClick={() => setBrowsing(!browsing)}
          >
            {t(browsing ? 'browse.close' : 'browse.open')}
          </Button>
        ) : null}
        {browsing && host ? (
          <FolderBrowser
            hostId={host.id}
            start={draft.defaultDir}
            onPick={(defaultDir) => {
              onChange({ defaultDir });
              setBrowsing(false);
            }}
          />
        ) : null}
      </div>
      <Field
        label={t('form.concurrency')}
        hint={t('form.concurrencyHint', { max: MAX_CONCURRENCY })}
        error={
          errors.includes('concurrency')
            ? t('invalid.concurrency', { max: MAX_CONCURRENCY })
            : undefined
        }
      >
        <Input
          inputMode="numeric"
          autoComplete="off"
          value={draft.concurrency}
          onChange={(event) => onChange({ concurrency: event.target.value.trim() })}
        />
      </Field>
      <EnvFields
        rows={draft.env}
        invalid={errors.includes('env')}
        onChange={(env) => onChange({ env })}
      />
      <Checkbox
        label={t('form.keepConnected')}
        description={t('form.keepConnectedHint')}
        checked={draft.keepConnected}
        onCheckedChange={(checked) => onChange({ keepConnected: checked === true })}
      />
      <Checkbox
        label={t('form.agentForwarding')}
        description={t('form.agentForwardingHint')}
        checked={draft.agentForwarding}
        onCheckedChange={(checked) => onChange({ agentForwarding: checked === true })}
      />
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-fg">{t('form.mode')}</span>
        <RadioGroup
          aria-label={t('form.mode')}
          value={draft.mode}
          onValueChange={(mode) => onChange({ mode })}
          options={(['agentless', 'remote-core'] as const).map((value) => ({
            value,
            label: t(`mode.${value}`),
            description: t(`mode.${value}Hint`),
          }))}
        />
        {host?.mode === 'remote-core' && draft.mode === 'agentless' ? (
          <p role="status" className="text-xs text-warning">
            {t('mode.leaves')}
          </p>
        ) : null}
      </div>
    </div>
  );
}
