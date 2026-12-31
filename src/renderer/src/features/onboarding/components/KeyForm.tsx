import { CircleAlert, CircleCheck, RotateCw } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { brandLabel } from '@/design-system/brands';
import { Button, Field, Input } from '@/design-system/primitives';
import { SubscriptionChoice, useKeyInput } from '@/features/providers';
import { supportsSubscription } from '@/services';
import type { OnboardingAction, OnboardingState, ProviderChoice } from '../lib/onboarding-reducer';
import { canTest } from '../lib/onboarding-reducer';

export interface KeyFormProps {
  provider: ProviderChoice;
  dispatch: (action: OnboardingAction) => void;
  state: OnboardingState;
  onKeyEdited: (filled: boolean) => void;
  onBaseUrl: (baseUrl: string) => void;
  /** Runs the test with the typed key (read from the field, never kept in state). */
  onTest: (key: string) => Promise<boolean>;
}

/**
 * The key field (a Secure Form field: uncontrolled, its value goes to the Core on Test), local
 * detection for Ollama, or base URL + optional key for "Other" (L26 §5.9).
 */
export function KeyForm({
  provider,
  dispatch,
  state,
  onKeyEdited,
  onBaseUrl,
  onTest,
}: KeyFormProps) {
  const { t } = useTranslation('onboarding');
  const { attach, onChange, read, clear } = useKeyInput();
  const status = state.keyStatus;
  const local = provider === 'ollama';
  const other = provider === 'other';
  const name = other ? t('connect.other') : brandLabel(provider);
  const ready = canTest(state);

  const start = () =>
    void onTest(read()).then((connected) => {
      if (connected) clear();
    });
  const run = () => {
    if (ready) start();
  };
  // A pasted key is whole, so it is tried at once; a typed one waits for the button.
  const pasted = useRef(false);
  // Choosing Ollama is the question whether it runs here: look at once.
  const looked = useRef(false);
  useEffect(() => {
    if (!local || looked.current) return;
    looked.current = true;
    start();
  });

  const result =
    status === 'ok' ? (
      <p className="flex animate-fade-in items-center gap-1.5 text-xs text-success">
        <CircleCheck strokeWidth={1.75} className="size-3.5" />
        {local
          ? t('connect.detected', { count: state.models ?? 0 })
          : t('connect.connected_models', { count: state.models ?? 0 })}
      </p>
    ) : status === 'invalid' || status === 'error' || status === 'not_running' ? (
      <p className="flex animate-fade-in items-center gap-1.5 text-xs text-danger">
        <CircleAlert strokeWidth={1.75} className="size-3.5" />
        {status === 'invalid'
          ? t('connect.invalid')
          : status === 'not_running'
            ? t('connect.ollama_not_running')
            : t('connect.error', { name })}
      </p>
    ) : null;

  const retry =
    status === 'error' && ready ? (
      <Button size="sm" variant="ghost" icon={<RotateCw strokeWidth={1.75} />} onClick={run}>
        {t('connect.retry')}
      </Button>
    ) : null;

  const labs =
    provider !== 'other' && provider !== 'ollama' && supportsSubscription(provider) ? (
      <SubscriptionChoice
        brand={provider}
        disabled={status === 'testing' || status === 'ok'}
        onStart={() => {
          clear();
          onKeyEdited(false);
          dispatch({ type: 'testStart' });
        }}
        onResult={(outcome) => dispatch({ type: 'testDone', outcome, provider })}
      />
    ) : null;

  if (provider === 'copilot')
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
        {labs}
        {result}
      </div>
    );

  if (local) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
        <p className="text-sm text-fg-secondary">{t('connect.local')}</p>
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            loading={status === 'testing'}
            disabled={!ready}
            onClick={run}
          >
            {t('connect.detect')}
          </Button>
          {result}
        </div>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault();
        run();
      }}
    >
      {other ? (
        <Field label={t('connect.baseUrl')}>
          <Input
            autoFocus
            spellCheck={false}
            value={state.baseUrl}
            placeholder="https://llm.example.com/v1"
            onChange={(event) => onBaseUrl(event.target.value)}
            className="font-mono text-xs"
          />
        </Field>
      ) : null}
      <Field
        label={t('connect.keyLabel', { name })}
        hint={result ? undefined : t('connect.keyHint')}
      >
        <div className="flex gap-2">
          <Input
            ref={attach}
            type="password"
            autoFocus={!other}
            autoComplete="off"
            spellCheck={false}
            invalid={status === 'invalid'}
            placeholder={t('connect.keyPlaceholder')}
            onPaste={() => {
              pasted.current = true;
            }}
            onChange={(event) => {
              onChange(event);
              const whole = event.target.value.trim().length >= 8;
              onKeyEdited(whole);
              if (pasted.current && whole && !other) start();
              pasted.current = false;
            }}
            containerClassName="flex-1"
            className="font-mono"
          />
          <Button
            type="submit"
            variant="secondary"
            loading={status === 'testing'}
            disabled={!ready}
          >
            {t('connect.test')}
          </Button>
        </div>
      </Field>
      <div className="flex items-center gap-2">
        {result}
        {retry}
      </div>
      {labs}
    </form>
  );
}
