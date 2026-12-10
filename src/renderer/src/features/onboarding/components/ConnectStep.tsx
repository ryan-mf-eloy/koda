import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { collapse, useVariants } from '@/design-system/motion';
import {
  PROVIDER_CHOICES,
  type OnboardingAction,
  type OnboardingState,
} from '../lib/onboarding-reducer';
import { KeyForm } from './KeyForm';
import { ProviderCard } from './ProviderCard';
import { StepHeading } from './StepHeading';

export interface ConnectStepProps {
  state: OnboardingState;
  dispatch: (action: OnboardingAction) => void;
  onTest: () => void;
}

/** Step 2: pick a provider, paste a key, test it. */
export function ConnectStep({ state, dispatch, onTest }: ConnectStepProps) {
  const { t } = useTranslation('onboarding');
  const variants = useVariants(collapse);
  return (
    <div className="flex flex-col gap-5">
      <StepHeading title={t('connect.title')} description={t('connect.description')} />
      <div className="grid grid-cols-3 gap-2">
        {PROVIDER_CHOICES.map((provider) => (
          <ProviderCard
            key={provider}
            provider={provider}
            selected={state.provider === provider}
            connected={state.provider === provider && state.keyStatus === 'ok'}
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
              provider={state.provider}
              value={state.key}
              status={state.keyStatus}
              onChange={(key) => dispatch({ type: 'setKey', key })}
              onTest={onTest}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
