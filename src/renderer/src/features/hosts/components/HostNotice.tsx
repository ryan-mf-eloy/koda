import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import { useDataLayer, useQuery, type HostView } from '@/services';
import { cn } from '@/shared/lib/cn';
import { hostErrorText, hostQuestion, hostState } from '../lib/state';
import { useHostName } from '../hooks/use-hosts';
import { answerHost } from '../lib/questions';

export interface HostNoticeProps {
  host: HostView;
  /** Its automations get their credentials again. Only the page of the hosts can do that. */
  onReenable?: () => void;
}

/** Why the host is not connected, and the step that only the person can take. */
export function HostNotice({ host, onReenable }: HostNoticeProps) {
  const { t } = useTranslation('hosts');
  const nameOf = useHostName();
  const { target } = useDataLayer();
  const asked = hostQuestion(host);
  const at = host.via ?? host.id;
  // The list knows that a key is refused, and only the host itself why.
  const { data: verdict } = useQuery(
    'hosts.get',
    { id: at as `hst_${string}` },
    { enabled: asked === 'changed-key', select: (view) => view.keyCheck?.verdict },
  );
  const question = asked === 'changed-key' && verdict === 'revoked' ? 'revoked' : asked;
  const loud = hostState(host) === 'blocked' || hostState(host) === 'failed';
  const way = host.via ? nameOf(host.via) : undefined;
  const text = question
    ? way && question !== 'reenable'
      ? t(`questionOnWay.${question}`, { name: way })
      : t(`question.${question}`)
    : host.error
      ? `${way ? `${t('through', { name: way })} ` : ''}${hostErrorText(host.error)}`
      : undefined;
  if (!text && !host.cleanupPending) return null;
  return (
    <div className="flex flex-col items-start gap-1.5">
      {text ? (
        <p
          role={loud ? 'alert' : 'status'}
          className={cn('text-xs', loud ? 'text-danger' : 'text-warning')}
        >
          {text}
        </p>
      ) : null}
      {asked && target === 'pwa' ? (
        <p className="text-xs text-fg-secondary">{t('common:local_only')}</p>
      ) : asked && question && (asked !== 'reenable' || onReenable) ? (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => (asked === 'reenable' ? onReenable?.() : answerHost(host, asked))}
        >
          {t(`answer.${question}`)}
        </Button>
      ) : null}
      {host.cleanupPending ? <p className="text-xs text-warning">{t('cleanupPending')}</p> : null}
    </div>
  );
}
