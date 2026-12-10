import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import type { MascotSpec, StarterAgent } from '@/domain';
import type { OnboardingAction, OnboardingState } from '../lib/onboarding-reducer';
import { ConnectStep } from './ConnectStep';
import { ReadyStep } from './ReadyStep';
import { StepFooter } from './StepFooter';
import { StyleStep } from './StyleStep';
import { TeamStep } from './TeamStep';
import { WelcomeStep } from './WelcomeStep';
import { useTimeouts } from '@/shared/hooks/use-timeouts';

export interface StepBodyProps {
  state: OnboardingState;
  dispatch: (action: OnboardingAction) => void;
  hero: MascotSpec;
  starters: StarterAgent[] | undefined;
  onFinish: () => void;
}

const TEST_MS = 900;

/** The current step's content plus its footer actions. */
export function StepBody({ state, dispatch, hero, starters, onFinish }: StepBodyProps) {
  const { t } = useTranslation('onboarding');
  const next = () => dispatch({ type: 'next' });
  const back = () => dispatch({ type: 'back' });
  const { later } = useTimeouts();
  const test = () => {
    dispatch({ type: 'testStart' });
    later(() => dispatch({ type: 'testDone' }), TEST_MS);
  };
  const team = (starters ?? []).filter((starter) => state.team.includes(starter.id));

  switch (state.step) {
    case 0:
      return (
        <>
          <div className="flex flex-1 flex-col p-8">
            <WelcomeStep spec={hero} />
          </div>
          <div className="flex justify-center pb-8">
            <Button variant="primary" size="lg" className="px-6" onClick={next}>
              {t('welcome.start')}
            </Button>
          </div>
        </>
      );
    case 1:
      return (
        <>
          <div className="flex flex-1 flex-col p-8 pb-6">
            <ConnectStep state={state} dispatch={dispatch} onTest={test} />
          </div>
          <StepFooter
            onBack={back}
            secondaryLabel={state.keyStatus === 'ok' ? undefined : t('connect.later')}
            onSecondary={next}
            primaryLabel={t('continue')}
            primaryDisabled={state.keyStatus !== 'ok'}
            onPrimary={next}
          />
        </>
      );
    case 2:
      return (
        <>
          <div className="flex flex-1 flex-col p-8 pb-6">
            <TeamStep
              starters={starters}
              selected={state.team}
              onToggle={(id) => dispatch({ type: 'toggleTeammate', id })}
            />
          </div>
          <StepFooter
            onBack={back}
            primaryLabel={team.length ? t('team.continue', { count: team.length }) : t('team.skip')}
            onPrimary={next}
          />
        </>
      );
    case 3:
      return (
        <>
          <div className="flex flex-1 flex-col p-8 pb-6">
            <StyleStep />
          </div>
          <StepFooter onBack={back} primaryLabel={t('continue')} onPrimary={next} />
        </>
      );
    default:
      return (
        <>
          <div className="flex flex-1 flex-col p-8">
            <ReadyStep team={team} />
          </div>
          <StepFooter onBack={back} primaryLabel={t('ready.open')} onPrimary={onFinish} />
        </>
      );
  }
}
