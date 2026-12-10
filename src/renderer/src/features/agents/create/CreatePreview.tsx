import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import type { MascotMood, MascotReaction } from '@/design-system/mascots';
import { fade, Presence, TypingDots, useVariants } from '@/design-system/motion';
import { services, useResource } from '@/services';
import { AgentModelIcon } from '../common/AgentModelIcon';
import type { CreationForm } from '../lib/creation';
import { librarySkills } from '../lib/skills';
import { useSkillLibrary } from '../skills/use-skill-library';
import { PreviewFacts } from './PreviewFacts';
import { PreviewStage } from './PreviewStage';
import { useTypedText } from './use-typed-text';

export interface CreatePreviewProps {
  form: CreationForm;
  generating: boolean;
  /** One-off gesture from `useCreationReactions`. */
  reaction?: MascotReaction;
}

/**
 * Sticky live preview of the agent being built: the mascot (idle, thinking while generating,
 * speaking while its greeting retypes, reacting to edits), then the facts — name, role, model,
 * connected tools and counts. Decorative motion only; nothing here takes focus or announces.
 */
export function CreatePreview({ form, generating, reaction }: CreatePreviewProps) {
  const { t } = useTranslation('agents');
  const swap = useVariants(fade);
  const models = useResource(() => services.providers.models(), []);
  const model = models.data?.find((item) => item.id === form.modelId);
  const library = librarySkills(useSkillLibrary().skills);
  const skills =
    form.skills.length + library.filter((skill) => !form.disabledSkills.includes(skill.id)).length;

  const name = form.name.trim() || t('create.preview.unnamed');
  const greeting = t(form.name.trim() ? 'create.preview.hello' : 'create.preview.helloUnnamed', {
    name,
    what: form.description.trim() || t('create.preview.defaultWhat'),
  });
  const { shown, typing } = useTypedText(greeting);
  const mood: MascotMood = generating ? 'thinking' : typing ? 'speaking' : 'idle';

  return (
    <aside
      className="w-full min-w-0 lg:sticky lg:top-0 lg:w-[400px] lg:shrink-0"
      aria-label={t('create.preview.label')}
    >
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <PreviewStage spec={form.mascot} mood={mood} reaction={reaction} label={name} />
        <div className="flex flex-col gap-4 border-t border-line p-5">
          <div className="flex flex-col items-center gap-0.5 text-center">
            <h2 className="max-w-full truncate text-xl font-semibold tracking-tight">{name}</h2>
            <p className="max-w-full truncate text-sm text-fg-muted">
              {form.role.trim() || t('create.preview.noRole')}
            </p>
            <div className="mt-1.5 grid h-5 place-items-center text-xs text-fg-secondary">
              <Presence>
                <motion.span
                  key={`${form.providerId}/${form.modelId}`}
                  variants={swap}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                  className="col-start-1 row-start-1 flex items-center gap-1.5"
                  data-model={form.modelId}
                >
                  <AgentModelIcon modelId={form.modelId} providerId={form.providerId} />
                  <span>{model?.name ?? form.modelId}</span>
                </motion.span>
              </Presence>
            </div>
          </div>
          <div className="rounded-bubble rounded-bl-sm bg-raised px-3.5 py-2.5 text-sm text-fg">
            {generating ? (
              <TypingDots />
            ) : (
              // The full text reserves the bubble's height so retyping never makes it jump.
              <span className="grid">
                <span aria-hidden className="invisible col-start-1 row-start-1">
                  {typing ? greeting : shown}
                </span>
                <span aria-hidden className="col-start-1 row-start-1">
                  {shown}
                </span>
                <span className="sr-only">{greeting}</span>
              </span>
            )}
          </div>
          <PreviewFacts
            tools={form.tools}
            skills={skills}
            knowledge={form.files.length + form.links.length}
          />
        </div>
      </div>
    </aside>
  );
}
