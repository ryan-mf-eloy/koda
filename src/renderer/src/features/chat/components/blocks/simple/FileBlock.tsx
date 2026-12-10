import { Download } from 'lucide-react';
import { Button, toast } from '@/design-system/primitives';
import { formatBytes } from '@/shared/lib/format';
import { BlockCard } from '../BlockCard';
import type { BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';
import { fileKind, middleTruncate } from './file-kind';
import { FileMark } from './FileMark';

export interface FileBlockProps {
  block: BlockOf<'file'>;
}

/** A shared file: type icon, middle-truncated name, size, Open / Download. */
export function FileBlock({ block }: FileBlockProps) {
  const { t } = useBlocksT();
  const kind = fileKind(block.mime, block.name);

  const simulate = (action: 'open' | 'download') =>
    toast({
      title: t(action === 'open' ? 'file.opening' : 'file.downloaded', { name: block.name }),
      tone: action === 'download' ? 'success' : 'neutral',
    });

  return (
    <BlockCard narrow className="flex items-center gap-3 p-3 pr-3.5">
      <FileMark name={block.name} mime={block.mime} size="lg" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium text-fg" title={block.name}>
          {middleTruncate(block.name, 40)}
        </span>
        <span className="text-xs text-fg-muted tabular">
          {t(`file.kind.${kind}`)} · {formatBytes(block.sizeBytes)}
        </span>
      </span>
      <Button variant="ghost" size="sm" onClick={() => simulate('open')}>
        {t('file.open')}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        icon={<Download strokeWidth={1.75} />}
        onClick={() => simulate('download')}
      >
        {t('file.download')}
      </Button>
    </BlockCard>
  );
}
