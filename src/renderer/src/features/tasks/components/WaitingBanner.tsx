import { CircleHelp, MessageSquare, Play } from 'lucide-react';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Agent, Task } from '@/domain';
import { Button } from '@/design-system/primitives';
import { fadeUp, useVariants } from '@/design-system/motion';
import { useTasksStore } from '../store/tasks-store';

export interface WaitingBannerProps {
  task: Task;
  agent: Agent | undefined;
}

/** Amber "Waiting on you" callout with the reason and the two ways to unblock. */
export function WaitingBanner({ task, agent }: WaitingBannerProps) {
  const { t } = useTranslation('tasks');
  const navigate = useNavigate();
  const update = useTasksStore((state) => state.update);
  const variants = useVariants(fadeUp);
  const chat = task.links.find((link) => link.kind === 'conversation');

  return (
    <motion.section
      variants={variants}
      initial="hidden"
      animate="visible"
      aria-label={t('waiting.title')}
      className="flex flex-col gap-2.5 rounded-lg border border-warning-line bg-warning-soft p-3"
    >
      <div className="flex items-center gap-2 text-sm font-medium text-warning">
        <CircleHelp strokeWidth={1.75} className="size-4" aria-hidden />
        {agent ? t('waiting.titleAgent', { name: agent.name }) : t('waiting.title')}
      </div>
      <p className="text-sm text-fg">{task.waitingReason ?? t('waiting.fallback')}</p>
      <div className="flex flex-wrap gap-2">
        {chat ? (
          <Button
            size="sm"
            variant="primary"
            icon={<MessageSquare strokeWidth={1.75} />}
            onClick={() => navigate(chat.href)}
          >
            {t('waiting.reply', { name: chat.label })}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant={chat ? 'secondary' : 'primary'}
          icon={<Play strokeWidth={1.75} />}
          onClick={() => update(task.id, { status: 'in-progress', waitingReason: undefined })}
        >
          {t('waiting.unblock')}
        </Button>
      </div>
    </motion.section>
  );
}
