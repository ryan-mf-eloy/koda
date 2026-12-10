import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Artifact } from '@/domain';
import { Button, Drawer, KeyValue } from '@/design-system/primitives';
import { formatBytes } from '@/shared/lib/format';
import { ArtifactKindIcon } from '../common/ArtifactKindIcon';
import { ArtifactPreview } from './ArtifactPreview';

export interface ArtifactDrawerProps {
  artifact: Artifact | null;
  onClose: () => void;
  onDownload: (artifact: Artifact) => void;
}

export function ArtifactDrawer({ artifact, onClose, onDownload }: ArtifactDrawerProps) {
  const { t, i18n } = useTranslation('agents');
  return (
    <Drawer
      open={artifact !== null}
      onOpenChange={(open) => !open && onClose()}
      width={520}
      closeLabel={t('common:actions.close')}
      title={artifact?.title}
      description={artifact?.summary}
      footer={
        artifact ? (
          <Button
            variant="primary"
            icon={<Download strokeWidth={1.75} />}
            onClick={() => onDownload(artifact)}
          >
            {t('common:actions.download')}
          </Button>
        ) : null
      }
    >
      {artifact ? (
        <div className="flex flex-col gap-5">
          <div className="flex items-center gap-3">
            <ArtifactKindIcon kind={artifact.kind} size="md" />
            <KeyValue
              className="flex-1"
              items={[
                { label: t('artifacts.kind'), value: t(`artifacts.kinds.${artifact.kind}`) },
                {
                  label: t('artifacts.updated'),
                  value: new Intl.DateTimeFormat(i18n.language, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  }).format(new Date(artifact.updatedAt)),
                },
                ...(artifact.sizeBytes
                  ? [{ label: t('artifacts.size'), value: formatBytes(artifact.sizeBytes) }]
                  : []),
              ]}
            />
          </div>
          <ArtifactPreview artifact={artifact} />
        </div>
      ) : null}
    </Drawer>
  );
}
