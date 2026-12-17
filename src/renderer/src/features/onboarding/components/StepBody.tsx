import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import type { MascotSpec } from '@/domain';
import type { OutputOf } from '@/services';
import { testAndConnect } from '../lib/onboarding-connect';
import type { OnboardingAction, OnboardingState } from '../lib/onboarding-reducer';
import type { VaultGate } from '../lib/use-vault-gate';
import { ConnectStep } from './ConnectStep';
import { ReadyStep } from './ReadyStep';
import { StepFooter } from './StepFooter';
import { StyleStep } from './StyleStep';
import { TeamStep } from './TeamStep';
import { WelcomeStep } from './WelcomeStep';

export interface StepBodyProps {
  state: OnboardingState;
  dispatch: (action: OnboardingAction) => void;
  hero: MascotSpec;
  starters: Starter[] | undefined;
  vault: VaultGate;
  /** Leaving the team step forward (`onboarding.createTeam`, L26 §5.9). */
  onTeamChosen: (team: Starter[]) => void;
  onFinish: () => void;
}

type Starter = OutputOf<'onboarding.starterTeam'>[number];

/** The current step's content plus its footer actions. */
export function StepBody({
  state,
  dispatch,
  hero,
  starters,
  vault,
  onTeamChosen,
  onFinish,
}: StepBodyProps) {
  const { t } = useTranslation('onboarding');
  const next = () => dispatch({ type: 'next' });
  const back = () => dispatch({ type: 'back' });
  /** Step 2's Test (L26 §5.9); the key is passed through, never stored. */
  const test = async (key: string): Promise<boolean> => {
    const provider = state.provider;
    if (!provider) return false;
    dispatch({ type: 'testStart' });
    const outcome = await testAndConnect({
      provider,
      key,
      baseUrl: state.baseUrl,
      label:
        provider === 'ollama' ? t('providers:connection.title') : t('providers:connection.apiKey'),
      otherName: t('connect.other'),
    });
    dispatch({ type: 'testDone', outcome, provider });
    return outcome.status === 'ok';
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
            <ConnectStep state={state} dispatch={dispatch} onTest={test} vault={vault} />
          </div>
          <StepFooter
            onBack={back}
            secondaryLabel={
              state.keyStatus === 'ok' || vault.state === 'later' ? undefined : t('connect.later')
            }
            onSecondary={vault.state === 'passphrase' ? vault.later : next}
            primaryLabel={t('continue')}
            primaryDisabled={state.keyStatus !== 'ok' && vault.state !== 'later'}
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
            onPrimary={() => {
              onTeamChosen(team);
              next();
            }}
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
