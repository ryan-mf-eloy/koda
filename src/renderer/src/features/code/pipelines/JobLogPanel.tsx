import { RotateCw, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PipelineJob } from '@/domain';
import { Button, Spinner } from '@/design-system/primitives';
import { formatDuration } from '@/shared/lib/format';
import { CheckGlyph } from '../shared/CheckGlyph';
import { LogView } from '../shared/LogView';
import { useStreamedLog } from './use-streamed-log';

export interface JobLogPanelProps {
  job: PipelineJob;
  stage: string;
  canExplain: boolean;
  onExplain: () => void;
  onRerun: () => void;
}

/** The selected job's log, following new lines while it runs. */
export function JobLogPanel({ job, stage, canExplain, onExplain, onRerun }: JobLogPanelProps) {
  const { t } = useTranslation('code');
  const running = job.status === 'running';
  const lines = useStreamedLog(job.log, running);
  return (
    <section
      className="flex min-h-0 flex-1 flex-col gap-2 px-6 pb-5"
      aria-label={t('pipelines.logOf', { name: job.name })}
    >
      <div className="flex h-9 shrink-0 items-center gap-2">
        <CheckGlyph status={job.status} size={14} />
        <h3 className="text-sm font-medium text-fg">{job.name}</h3>
        <span className="text-xs text-fg-muted">
          {t(`pipelines.stage.${stage}`, { defaultValue: stage })}
          {job.durationSeconds ? ` · ${formatDuration(job.durationSeconds)}` : ''}
        </span>
        {running ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-warning">
            <Spinner size={12} />
            {t('pipelines.following')}
          </span>
        ) : null}
        <span className="flex-1" />
        {canExplain ? (
          <Button
            size="sm"
            variant="ghost"
            className="text-ai hover:text-ai"
            icon={<Sparkles strokeWidth={1.75} />}
            onClick={onExplain}
          >
            {t('pipelines.explain')}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="secondary"
          icon={<RotateCw strokeWidth={1.75} />}
          disabled={running || job.status === 'queued'}
          onClick={onRerun}
        >
          {t('pipelines.rerunJob')}
        </Button>
      </div>
      {lines.length > 0 ? (
        <LogView lines={lines} follow={running} className="min-h-40 flex-1" label={job.name} />
      ) : (
        <div className="flex min-h-40 flex-1 items-center justify-center rounded-lg bg-inset text-sm text-fg-muted">
          {job.status === 'queued' ? t('pipelines.waiting') : t('checks.noLog')}
        </div>
      )}
    </section>
  );
}
