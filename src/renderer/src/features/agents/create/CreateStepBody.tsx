import { AnimatePresence, motion } from 'motion/react';
import { fadeUp, useVariants } from '@/design-system/motion';
import type { CreationForm, CreationStep, StepErrors } from '../lib/creation';
import { StepAbilities } from './StepAbilities';
import { StepBrain } from './StepBrain';
import { StepIdentity } from './StepIdentity';
import { StepReview } from './StepReview';
import { StepStart } from './StepStart';

export interface CreateStepBodyProps {
  step: CreationStep;
  form: CreationForm;
  errors: StepErrors;
  onChange: (changes: Partial<CreationForm>) => void;
  onReplace: (form: CreationForm) => void;
  generating: boolean;
  setGenerating: (value: boolean) => void;
  onGenerated: () => void;
  onEditStep: (step: CreationStep) => void;
}

/** The current step's form, cross-faded between steps. */
export function CreateStepBody(props: CreateStepBodyProps) {
  const variants = useVariants(fadeUp);
  const { step, form, errors, onChange } = props;
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={step} variants={variants} initial="hidden" animate="visible" exit="exit">
        {step === 'start' ? (
          <StepStart
            form={form}
            errors={errors}
            onChange={onChange}
            onReplace={props.onReplace}
            generating={props.generating}
            setGenerating={props.setGenerating}
            onGenerated={props.onGenerated}
          />
        ) : null}
        {step === 'identity' ? (
          <StepIdentity form={form} errors={errors} onChange={onChange} />
        ) : null}
        {step === 'brain' ? <StepBrain form={form} errors={errors} onChange={onChange} /> : null}
        {step === 'abilities' ? <StepAbilities form={form} onChange={onChange} /> : null}
        {step === 'review' ? (
          <StepReview form={form} errors={errors} onEditStep={props.onEditStep} />
        ) : null}
      </motion.div>
    </AnimatePresence>
  );
}
