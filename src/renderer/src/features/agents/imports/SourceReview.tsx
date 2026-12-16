import { useEffect, useState } from 'react';
import type { ReviewSkill, SkillDetail } from './types';
import { useTranslation } from 'react-i18next';
import { Checkbox, Skeleton } from '@/design-system/primitives';
import { Retry } from '../common/Retry';
import { reviewFiles } from './source';

export function SourceReview({
  skill,
  trusted,
  trust,
  disabled,
}: {
  skill: ReviewSkill | SkillDetail;
  trusted: boolean;
  trust: (value: boolean) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation('agents');
  const [attempt, setAttempt] = useState(0);
  const [files, setFiles] = useState<ReviewSkill['files'] | null>();
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    void reviewFiles(skill, signal)
      .then((result) => {
        if (!signal.aborted) setFiles(result);
      })
      .catch(() => {
        if (!signal.aborted) setFiles(null);
      });
    return () => controller.abort();
  }, [skill, attempt]);
  const blocked = 'secretDetected' in skill && skill.secretDetected;
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-md border border-line p-3 text-sm">
      <strong>
        {skill.title} · {skill.name}
      </strong>
      <p>{skill.description}</p>
      <p>{skill.tools.join(', ')}</p>
      <pre className="overflow-auto break-words whitespace-pre-wrap">{skill.instructions}</pre>
      {files === null ? (
        <Retry retry={() => setAttempt((n) => n + 1)} />
      ) : !files ? (
        <Skeleton lines={2} />
      ) : (
        files.map((file) => (
          <div key={file.name}>
            <strong>
              {file.name} {file.script ? t('transfer.script') : null}
            </strong>
            <p className="text-xs break-all">
              {file.sizeBytes} B · SHA-256 {file.sha256}
            </p>
            {file.text !== undefined && (
              <pre className="max-h-72 overflow-auto break-words whitespace-pre-wrap">
                {file.text}
              </pre>
            )}
          </div>
        ))
      )}
      {blocked && <p role="alert">{t('transfer.sanitized')}</p>}
      <Checkbox
        label={t('transfer.trust')}
        checked={trusted}
        disabled={blocked || disabled || !files}
        onCheckedChange={(value) => trust(value === true)}
      />
    </section>
  );
}
