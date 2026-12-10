import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, IconButton, Input } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { standInKey } from '../lib/connection';
import { concealMasked, looksLikeKey } from '../lib/mask';

export interface ApiKeyFieldProps {
  maskedKey?: string;
  /** Start in replace mode (e.g. from "Update key"). */
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  onSave: (key: string) => void;
  invalid?: boolean;
}

/** Saved key shown masked with reveal; "Replace" swaps in an input. */
export function ApiKeyField({
  maskedKey,
  editing,
  onEditingChange,
  onSave,
  invalid,
}: ApiKeyFieldProps) {
  const { t } = useTranslation('providers');
  const [revealed, setRevealed] = useState(false);
  const [draft, setDraft] = useState('');
  const valid = looksLikeKey(draft);

  if (editing || !maskedKey) {
    return (
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) return;
          onSave(draft.trim());
          setDraft('');
        }}
      >
        <Input
          autoFocus
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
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
              setDraft('');
              onEditingChange(false);
            }}
          >
            {t('common:actions.cancel')}
          </Button>
        ) : null}
        <Button type="submit" variant="primary" disabled={!valid}>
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
          {revealed ? standInKey(maskedKey) : concealMasked(maskedKey)}
        </span>
        <IconButton
          size="sm"
          className="-mr-1.5"
          label={revealed ? t('connection.hideKey') : t('connection.revealKey')}
          onClick={() => setRevealed((value) => !value)}
        >
          {revealed ? <EyeOff strokeWidth={1.75} /> : <Eye strokeWidth={1.75} />}
        </IconButton>
      </div>
      <Button variant="secondary" onClick={() => onEditingChange(true)}>
        {t('connection.replace')}
      </Button>
    </div>
  );
}
