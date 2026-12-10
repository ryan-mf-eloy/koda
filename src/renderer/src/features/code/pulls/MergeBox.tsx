import { CircleAlert, CircleCheck, GitMerge, GitPullRequestClosed, Loader } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PullRequest } from '@/domain';
import { Button, SplitButton, Switch, Timestamp, toast } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { mergeState, summarizeChecks, type MergeState } from '../lib/merge-state';
import { prKey, useReviewStore, type MergeMethod } from '../store/review-store';
import { MergeChecklist } from './MergeChecklist';

export interface MergeBoxProps {
  pr: PullRequest;
}

const look: Record<MergeState, { box: string; icon: string; Icon: typeof GitMerge }> = {
  // A neutral card for every state: the icon carries the colour, so the side panel stays calm.
  merged: { box: 'border-line bg-surface', icon: 'text-ai', Icon: GitMerge },
  closed: { box: 'border-line bg-surface', icon: 'text-danger', Icon: GitPullRequestClosed },
  'changes-requested': { box: 'border-line bg-surface', icon: 'text-danger', Icon: CircleAlert },
  failing: { box: 'border-line bg-surface', icon: 'text-danger', Icon: CircleAlert },
  pending: { box: 'border-line bg-surface', icon: 'text-warning', Icon: Loader },
  ready: { box: 'border-success-line bg-surface', icon: 'text-success', Icon: CircleCheck },
};

const METHODS: MergeMethod[] = ['squash', 'merge', 'rebase'];

/** Whether the PR can merge, why not, and the Merge action. */
export function MergeBox({ pr }: MergeBoxProps) {
  const { t } = useTranslation('code');
  const key = prKey(pr.repoId, pr.number);
  const method = useReviewStore((s) => s.mergeMethod[key] ?? 'squash');
  const mergedInfo = useReviewStore((s) => s.merged[key]);
  const whenReady = useReviewStore((s) => s.mergeWhenReady[key] ?? false);
  const { setMergeMethod, toggleMergeWhenReady, merge } = useReviewStore.getState();
  const [busy, setBusy] = useState(false);
  const state = mergeState(pr);
  const summary = summarizeChecks(pr.checks);
  const { box, icon, Icon } = look[state];

  const doMerge = () => {
    setBusy(true);
    setTimeout(() => {
      merge(key);
      setBusy(false);
      toast({ title: t('merge.done', { number: pr.number }), tone: 'success' });
    }, 900);
  };

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-lg border p-3 transition-colors duration-(--duration-slow)',
        box,
      )}
    >
      <div className="flex items-start gap-2.5">
        <Icon
          strokeWidth={1.75}
          className={cn(
            'mt-0.5 size-5 shrink-0',
            icon,
            state === 'pending' && 'animate-spin [animation-duration:2.4s]',
          )}
        />
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-sm font-medium text-fg">
            {t(`merge.title.${state}`, {
              count: state === 'failing' ? summary.failed : summary.running,
            })}
          </h3>
          <p className="text-xs text-fg-secondary">
            {state === 'merged' ? (
              <>
                {t('merge.mergedInto', {
                  branch: pr.targetBranch,
                  method: t(`merge.method.${mergedInfo?.method ?? 'squash'}`),
                })}{' '}
                <Timestamp date={mergedInfo?.at ?? pr.updatedAt} />
              </>
            ) : (
              t(`merge.description.${state}`, { branch: pr.targetBranch })
            )}
          </p>
        </div>
      </div>
      {state === 'merged' || state === 'closed' ? null : <MergeChecklist pr={pr} />}
      {state === 'ready' || state === 'pending' ? (
        <div className="flex flex-col gap-2.5">
          <SplitButton
            variant="primary"
            className="w-full [&>button:first-child]:flex-1"
            icon={<GitMerge strokeWidth={1.75} />}
            loading={busy}
            disabled={state !== 'ready'}
            onClick={doMerge}
            selected={method}
            menuLabel={t('merge.methodLabel')}
            onSelect={(value) => setMergeMethod(key, value as MergeMethod)}
            options={METHODS.map((value) => ({
              value,
              label: t(`merge.method.${value}`),
              description: t(`merge.methodHint.${value}`),
            }))}
          >
            {t(`merge.action.${method}`)}
          </SplitButton>
          <Switch
            size="sm"
            checked={whenReady}
            onCheckedChange={() => toggleMergeWhenReady(key)}
            label={<span className="text-xs text-fg-secondary">{t('merge.whenReady')}</span>}
          />
        </div>
      ) : null}
      {state === 'merged' ? (
        <Button
          size="sm"
          variant="secondary"
          onClick={() =>
            toast({ title: t('merge.branchDeleted', { branch: pr.sourceBranch }), duration: 2500 })
          }
        >
          {t('merge.deleteBranch')}
        </Button>
      ) : null}
    </div>
  );
}
