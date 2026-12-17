import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { useSubscription } from '@/features/providers';
import { MascotLoader } from '@/design-system/mascots';
import { collapse, useVariants } from '@/design-system/motion';
import {
  PROVIDER_CHOICES,
  type OnboardingAction,
  type OnboardingState,
} from '../lib/onboarding-reducer';
import type { VaultGate } from '../lib/use-vault-gate';
import { KeyForm } from './KeyForm';
import { PassphraseCard } from './PassphraseCard';
import { ProviderCard } from './ProviderCard';
import { StepHeading } from './StepHeading';

export interface ConnectStepProps {
  state: OnboardingState;
  dispatch: (action: OnboardingAction) => void;
  onTest: (key: string) => Promise<boolean>;
  vault: VaultGate;
}

/**
 * Step 2: pick a provider, paste a key, test it. The vault comes first (L26 §4.1): no key field
 * shows until it can hold a key.
 */
export function ConnectStep({ state, dispatch, onTest, vault }: ConnectStepProps) {
  const { t } = useTranslation('onboarding');
  const variants = useVariants(collapse);
  const copilot = useSubscription('copilot');
  const choices =
    copilot.ready || state.provider === 'copilot'
      ? [...PROVIDER_CHOICES, 'copilot' as const]
      : PROVIDER_CHOICES;
  const heading = <StepHeading title={t('connect.title')} description={t('connect.description')} />;
  if (vault.state === 'checking')
    return (
      <div className="flex flex-col gap-5">
        {heading}
        <MascotLoader variant="inline" className="py-8" />
      </div>
    );
  if (vault.state === 'passphrase' || vault.state === 'later')
    return (
      <div className="flex flex-col gap-5">
        {heading}
        <PassphraseCard state={vault.state} onSubmit={vault.setPassphrase} />
      </div>
    );
  return (
    <div className="flex flex-col gap-5">
      {heading}
      <div className="grid grid-cols-3 gap-2">
        {choices.map((provider) => (
          <ProviderCard
            key={provider}
            provider={provider}
            selected={state.provider === provider}
            connected={state.provider === provider && state.keyStatus === 'ok'}
            disabled={state.keyStatus === 'testing'}
            onSelect={() => dispatch({ type: 'selectProvider', provider })}
          />
        ))}
      </div>
      <AnimatePresence initial={false}>
        {state.provider ? (
          <motion.div
            key="key-form"
            variants={variants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="overflow-hidden"
          >
            <KeyForm
              key={state.provider}
              provider={state.provider}
              state={state}
              onKeyEdited={(filled) => dispatch({ type: 'keyEdited', filled })}
              onBaseUrl={(baseUrl) => dispatch({ type: 'setBaseUrl', baseUrl })}
              onTest={onTest}
              dispatch={dispatch}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
