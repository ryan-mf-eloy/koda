import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import type { HostView } from '@/services';
import { cn } from '@/shared/lib/cn';
import { translateMessage } from '@/shared/i18n/translate-message';
import { hostQuestion, hostState, isAstray, type HostAnswer } from '../lib/state';
import { useHostName } from '../hooks/use-hosts';

export interface HostNoticeProps {
  host: HostView;
  onAnswer: (answer: HostAnswer) => void;
}

/** Why the host is not connected, and the step that only the person can take. */
export function HostNotice({ host, onAnswer }: HostNoticeProps) {
  const { t } = useTranslation('hosts');
  const nameOf = useHostName();
  const question = hostQuestion(host);
  // The way back is a step of the person too. Behind a jump host it is that one's.
  const astray = isAstray(host) && !host.via;
  const loud = hostState(host) === 'blocked' || hostState(host) === 'failed';
  const text = question
    ? t(`question.${question}`)
    : astray
      ? t('question.moved')
      : host.error
        ? translateMessage(host.error)
        : undefined;
  if (!text && !host.cleanupPending && !host.killSwitchOn) return null;
  return (
    <div className="flex flex-col items-start gap-1.5">
      {text ? (
        <p
          role={loud ? 'alert' : 'status'}
          className={cn('text-xs', loud ? 'text-danger' : 'text-warning')}
        >
          {host.via ? t('through', { name: nameOf(host.via) }) : null} {text}
        </p>
      ) : null}
      {question ? (
        <Button size="sm" variant="secondary" onClick={() => onAnswer(question)}>
          {t(`answer.${question}`)}
        </Button>
      ) : null}
      {astray ? (
        <div className="flex flex-wrap gap-2">
          {host.archivedAt ? null : (
            <>
              <Button size="sm" variant="secondary" onClick={() => onAnswer('edit')}>
                {t('moved.edit')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onAnswer('later')}>
                {t('moved.later')}
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => onAnswer('give-up')}>
            {t('owed.abandon', { name: host.name })}
          </Button>
        </div>
      ) : null}
      {host.killSwitchOn ? (
        <p role="status" className="text-xs text-danger">
          {t('killSwitchOn')}
        </p>
      ) : null}
      {host.cleanupPending ? <p className="text-xs text-warning">{t('cleanupPending')}</p> : null}
    </div>
  );
}
