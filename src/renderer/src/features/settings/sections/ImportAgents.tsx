import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import { SettingRow } from '../components/SettingRow';
import { useAgentReview, type ReviewProps } from './AgentImportReviewProvider';
import { ArchiveChoiceDialog } from './ArchiveChoiceDialog';
import { useArchiveImport } from './use-archive-import';

export function ImportAgents() {
  const Review = useAgentReview();
  return <ImportPanel Review={Review} />;
}
function ImportPanel({ Review }: { Review: ComponentType<ReviewProps> | undefined }) {
  const { t } = useTranslation('settings');
  const admission = useArchiveImport(!!Review);
  const { source, review, stage, failure } = admission;
  const busy = !!(stage || source || review);
  return (
    <SettingRow
      id="addAgents"
      below={
        <>
          {failure && (
            <p role="alert" className="text-xs text-danger">
              {t(`archive.${failure}`)}
            </p>
          )}
          {stage && (
            <p role="status" className="text-xs text-fg-muted">
              {t(`archive.${stage}`)}
            </p>
          )}
          {source && (
            <ArchiveChoiceDialog
              key={source.archiveId}
              source={source}
              pending={!!stage}
              close={admission.close}
              prepare={admission.prepare}
            />
          )}
          {Review && review && (
            <Review
              key={review.importId}
              review={review}
              onImported={admission.completed}
              onClose={admission.completed}
            />
          )}
        </>
      }
    >
      {(admission.waiting || failure === 'reviews') && (
        <Button size="sm" disabled={busy} onClick={() => void admission.resume()}>
          {t('archive.pending')}
        </Button>
      )}
      <Button size="sm" disabled={busy || !Review} onClick={() => void admission.choose()}>
        {t('archive.add')}
      </Button>
    </SettingRow>
  );
}
