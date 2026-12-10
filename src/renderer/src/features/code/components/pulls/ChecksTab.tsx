import { RotateCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PullRequest } from '@/domain';
import { Button } from '@/design-system/primitives';
import { sortChecks, summarizeChecks } from '../../lib/merge-state';
import { prKey, useReviewStore } from '../../store/review-store';
import { CheckRow } from './CheckRow';

export interface ChecksTabProps {
  pr: PullRequest;
}

/** Every check, failing first, each expandable to its log. */
export function ChecksTab({ pr }: ChecksTabProps) {
  const { t } = useTranslation('code');
  const rerun = useReviewStore((s) => s.rerun);
  const key = prKey(pr.repoId, pr.number);
  const summary = summarizeChecks(pr.checks);
  const failing = pr.checks.filter((c) => c.status === 'failure' || c.status === 'cancelled');

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 px-6 py-5">
      <div className="flex items-center gap-3">
        <p className="flex-1 text-sm text-fg-secondary">
          {t('checks.summary', {
            passed: summary.passed,
            failed: summary.failed,
            running: summary.running,
          })}
        </p>
        <Button
          size="sm"
          variant="secondary"
          icon={<RotateCw strokeWidth={1.75} />}
          disabled={failing.length === 0}
          onClick={() => rerun(failing.map((c) => `${key}:${c.id}`))}
        >
          {t('checks.rerunFailed')}
        </Button>
      </div>
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        {sortChecks(pr.checks).map((check) => (
          <CheckRow key={check.id} check={check} onRerun={() => rerun([`${key}:${check.id}`])} />
        ))}
      </div>
    </div>
  );
}
