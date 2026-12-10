import { KeyRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Field, Input } from '@/design-system/primitives';
import { defaultBaseUrl } from '../lib/catalog';
import type { ProviderChoice } from './ProviderPickerGrid';

export interface AddProviderDraft {
  name: string;
  baseUrl: string;
  key: string;
}

export interface AddProviderFormProps {
  choice: ProviderChoice;
  draft: AddProviderDraft;
  onChange: (draft: AddProviderDraft) => void;
  onSubmit: () => void;
}

/** Step 2: name, base URL and key, depending on the kind of provider. */
export function AddProviderForm({ choice, draft, onChange, onSubmit }: AddProviderFormProps) {
  const { t } = useTranslation('providers');
  const set = (patch: Partial<AddProviderDraft>) => onChange({ ...draft, ...patch });
  const catalog = choice.kind === 'catalog';

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {!catalog ? (
        <Field label={t('add.name')}>
          <Input
            autoFocus
            value={draft.name}
            onChange={(event) => set({ name: event.target.value })}
          />
        </Field>
      ) : null}
      {choice.kind !== 'local' ? (
        <Field
          label={t('connection.apiKey')}
          hint={t('add.keyHint')}
          optional={!catalog}
          optionalLabel={t('common:optional')}
        >
          <Input
            autoFocus={catalog}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={draft.key}
            onChange={(event) => set({ key: event.target.value })}
            placeholder={t('connection.pasteKey')}
            leading={<KeyRound strokeWidth={1.75} className="size-3.5" />}
            className="font-mono"
          />
        </Field>
      ) : null}
      <Field
        label={t('connection.baseUrl')}
        optional={catalog}
        optionalLabel={t('common:optional')}
        hint={choice.kind === 'local' ? t('local.baseUrlHint') : undefined}
      >
        <Input
          value={draft.baseUrl}
          spellCheck={false}
          placeholder={catalog ? defaultBaseUrl(choice.provider.brand) : 'https://llm.acme.dev/v1'}
          onChange={(event) => set({ baseUrl: event.target.value })}
          className="font-mono text-xs"
        />
      </Field>
      <button type="submit" hidden aria-hidden tabIndex={-1} />
    </form>
  );
}
