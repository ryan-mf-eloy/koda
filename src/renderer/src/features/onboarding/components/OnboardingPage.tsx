import { AnimatePresence, motion, type Variants } from 'motion/react';
import { useReducer, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button } from '@/design-system/primitives';
import { duration, ease } from '@/design-system/tokens';
import type { MascotSpec } from '@/domain';
import { services, useResource } from '@/services';
import { usePageTab } from '@/shared/layout';
import { cn } from '@/shared/lib/cn';
import { platform } from '@/shared/lib/platform';
import { useReducedMotion } from '@/shared/preferences';
import { initialOnboarding, LAST_STEP, onboardingReducer } from '../lib/onboarding-reducer';
import { DriftingBackdrop } from './DriftingBackdrop';
import { ProgressDots } from './ProgressDots';
import { StepBody } from './StepBody';

const FIRST_CHAT = '/chat/launch';
const fallbackHero: MascotSpec = { seed: 'nova', shape: 'circle', hue: 'honey', accessory: 'none' };

const slide: Variants = {
  enter: (direction: number) => ({ opacity: 0, x: direction * 24 }),
  center: { opacity: 1, x: 0, transition: { duration: duration.slow, ease: ease.out } },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction * -16,
    transition: { duration: duration.fast, ease: ease.out },
  }),
};

/** /welcome — five short steps on the frame background, without the app shell. */
export function OnboardingPage() {
  const { t } = useTranslation('onboarding');
  usePageTab({ title: t('title') });
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const [state, dispatch] = useReducer(onboardingReducer, initialOnboarding);
  const [leaving, setLeaving] = useState(false);
  const starters = useResource(() => services.onboarding.starterTeam(), []);
  const agents = useResource(() => services.agents.list(), []);
  const hero = agents.data?.find((agent) => agent.id === 'nova')?.mascot ?? fallbackHero;

  const finish = () => (reduced ? void navigate(FIRST_CHAT) : setLeaving(true));

  return (
    <motion.div
      className="relative flex h-full flex-col overflow-hidden bg-frame text-fg"
      animate={{ opacity: leaving ? 0 : 1 }}
      transition={{ duration: duration.slow, ease: ease.out }}
      onAnimationComplete={() => leaving && void navigate(FIRST_CHAT)}
    >
      <DriftingBackdrop />
      {/* Off macOS the native caption buttons sit top-right; keep Skip clear of them. */}
      <header
        className={cn(
          'relative z-10 flex h-10 shrink-0 items-center justify-end px-3 drag-region',
          platform !== 'mac' && 'pr-37',
        )}
      >
        {state.step < LAST_STEP ? (
          <Button variant="ghost" size="sm" className="no-drag" onClick={finish}>
            {t('skip')}
          </Button>
        ) : null}
      </header>
      <main className="relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 py-4">
        <div className="flex w-full max-w-[560px] flex-col overflow-hidden rounded-2xl border border-line bg-canvas shadow-lg">
          <div className="relative flex min-h-[460px] flex-col overflow-hidden">
            <AnimatePresence mode="wait" custom={state.direction} initial={false}>
              <motion.div
                key={state.step}
                custom={state.direction}
                variants={reduced ? undefined : slide}
                initial="enter"
                animate="center"
                exit="exit"
                className="flex flex-1 flex-col"
              >
                <StepBody
                  state={state}
                  dispatch={dispatch}
                  hero={hero}
                  starters={starters.data}
                  onFinish={finish}
                />
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </main>
      <footer className="relative z-10 flex h-14 shrink-0 items-center justify-center">
        <ProgressDots step={state.step} onGoto={(step) => dispatch({ type: 'goto', step })} />
      </footer>
    </motion.div>
  );
}
