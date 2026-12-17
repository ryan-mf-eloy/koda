import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentPermissions } from '@/domain';
import { Button, SegmentedControl } from '@/design-system/primitives';
import type { RuntimePolicy } from '@/features/providers';
import type { AgentView } from '@/services';
import { alreadyCovered, externalAck, updateApprovals } from '../lib/external-access';
import { audiences } from '../lib/permissions';
import { AudienceReview, ExternalSummary } from './AudienceReview';

interface Props {
  agent: AgentView;
  policy: RuntimePolicy;
  dirty?: boolean;
  compact?: boolean;
  patch: (
    next: Partial<
      Pick<
        AgentView,
        'permissions' | 'externalMemory' | 'externalKnowledge' | 'externalRuntimeAcks'
      >
    >,
  ) => void;
}

export function ExternalAccess({ agent, policy, dirty, compact, patch }: Props) {
  const { t } = useTranslation('agents');
  const [review, setReview] = useState<string>();
  const [dismissed, setDismissed] = useState<string>();
  const { view, local } = policy;
  const { permissions } = agent;
  const active = permissions.audience === 'anyone';
  const entry = view && externalAck(view);
  const saved = agent.externalRuntimeAcks ?? [];
  const missing = !!entry && !alreadyCovered(saved, entry);
  const signature = JSON.stringify([
    agent.coreId,
    agent.modelId,
    agent.credentialId,
    view?.runtime,
    view?.target,
    entry?.rows,
  ]);
  const blocked = dirty
    ? t('providers:policy.saveFirst')
    : !local
      ? t('providers:policy.desktop')
      : policy.checking || !view || (view.external.ackRequired && !entry)
        ? t('providers:policy.unavailable')
        : undefined;
  const auto = active && missing && dismissed !== signature;
  const close = () => {
    setReview(undefined);
    setDismissed(signature);
  };
  const choose = (audience: AgentPermissions['audience']) => {
    if (!local && audiences.indexOf(audience) > audiences.indexOf(permissions.audience)) return;
    if (audience !== 'anyone') {
      patch({ permissions: { ...permissions, audience } });
      return;
    }
    if (!blocked) setReview(signature);
  };
  if (compact && !active) return null;
  return (
    <div className="flex flex-col gap-2 text-sm">
      {!compact && (
        <>
          <h3 className="font-medium">{t('permissions.audience')}</h3>
          <SegmentedControl<AgentPermissions['audience']>
            value={permissions.audience}
            onValueChange={choose}
            aria-label={t('permissions.audience')}
            className="self-start"
            options={audiences.map((value) => ({
              value,
              label: t('permissions.audiences.' + value + '.label'),
              disabled:
                (value === 'anyone' && !!blocked) ||
                (!local && audiences.indexOf(value) > audiences.indexOf(permissions.audience)),
              disabledHint: blocked,
            }))}
          />
          <p className="text-xs text-fg-muted">
            {t('permissions.audiences.' + permissions.audience + '.description')}
          </p>
        </>
      )}
      {active && (
        <>
          {!compact && <ExternalSummary agent={agent} entry={entry} />}
          {missing && <p className="text-xs text-warning">{t('external.missing')}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!!blocked}
              onClick={() => setReview(signature)}
            >
              {t('external.review')}
            </Button>
            {!compact && saved.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  close();
                  patch({ externalRuntimeAcks: [] });
                }}
              >
                {t('external.reset')}
              </Button>
            )}
          </div>
        </>
      )}
      {blocked && <p className="text-xs text-fg-secondary">{blocked}</p>}
      {!blocked && (review === signature || auto) && (
        <AudienceReview
          key={signature}
          agent={agent}
          entry={entry}
          close={close}
          onSave={(externalMemory, externalKnowledge) => {
            close();
            patch({
              permissions: { ...permissions, audience: 'anyone' },
              externalKnowledge,
              externalMemory,
              externalRuntimeAcks: updateApprovals(saved, entry),
            });
          }}
        />
      )}
    </div>
  );
}
