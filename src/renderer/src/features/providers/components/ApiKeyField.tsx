import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Input } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { useKeyInput } from '../lib/key-input';
import { concealMasked } from '../lib/mask';

export interface ApiKeyFieldProps {
  maskedKey?: string;
  /** Start in replace mode (e.g. from "Update key"). */
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  /** Sends the key to the Core (Secure Form); resolves true once it is stored. */
  onSave: (key: string) => Promise<boolean>;
  invalid?: boolean;
}

/**
 * The saved key as the Core's masked hint (L04 §2.2: a key never comes back); "Replace" swaps in
 * an uncontrolled input whose value goes straight to the Secure Form.
 */
export function ApiKeyField({
  maskedKey,
  editing,
  onEditingChange,
  onSave,
  invalid,
}: ApiKeyFieldProps) {
  const { t } = useTranslation('providers');
  const {
    attach,
    onChange: onKeyChange,
    valid: keyValid,
    read: readKey,
    clear: clearKey,
  } = useKeyInput();
  const [saving, setSaving] = useState(false);

  if (editing || !maskedKey) {
    return (
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!keyValid || saving) return;
          setSaving(true);
          void onSave(readKey())
            .then((saved) => {
              if (saved) clearKey();
            })
            .finally(() => setSaving(false));
        }}
      >
        <Input
          ref={attach}
          autoFocus
          type="password"
          autoComplete="off"
          spellCheck={false}
          onChange={onKeyChange}
          placeholder={t('connection.pasteKey')}
          aria-label={t('connection.apiKey')}
          leading={<KeyRound strokeWidth={1.75} className="size-3.5" />}
          containerClassName="flex-1"
          className="font-mono"
        />
        {maskedKey ? (
          <Button
            variant="ghost"
            onClick={() => {
              clearKey();
              onEditingChange(false);
            }}
          >
            {t('common:actions.cancel')}
          </Button>
        ) : null}
        <Button type="submit" variant="primary" loading={saving} disabled={!keyValid || saving}>
          {t('common:actions.save')}
        </Button>
      </form>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <div
        className={cn(
          'flex h-control-md min-w-0 flex-1 items-center gap-2 rounded-lg border bg-inset px-2.5',
          invalid ? 'border-danger-line' : 'border-line',
        )}
      >
        <KeyRound strokeWidth={1.75} className="size-3.5 shrink-0 text-fg-muted" />
        <span
          className="min-w-0 flex-1 truncate font-mono text-xs text-fg-secondary"
          aria-label={t('connection.apiKey')}
        >
          {concealMasked(maskedKey)}
        </span>
      </div>
      <Button variant="secondary" onClick={() => onEditingChange(true)}>
        {t('connection.replace')}
      </Button>
    </div>
  );
}
