import { FileImage, FileText, Link2, Paperclip, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatBytes } from '@/shared/lib/format';
import type { Attachment } from '../model';

export interface AttachmentChipProps {
  attachment: Attachment;
  onRemove?: () => void;
}

const iconClass = 'size-3.5 shrink-0 text-fg-muted';

function iconFor(mime: string) {
  if (mime.startsWith('image/')) return <FileImage strokeWidth={1.75} className={iconClass} />;
  if (mime === 'text/uri-list') return <Link2 strokeWidth={1.75} className={iconClass} />;
  if (mime.startsWith('text/') || mime.includes('pdf') || mime.includes('document'))
    return <FileText strokeWidth={1.75} className={iconClass} />;
  return <Paperclip strokeWidth={1.75} className={iconClass} />;
}

/** A file attached to a message: type icon, name, size and an optional remove button. */
export function AttachmentChip({ attachment, onRemove }: AttachmentChipProps) {
  const { t } = useTranslation('chat');
  return (
    <span className="inline-flex h-8 max-w-60 items-center gap-2 rounded-lg border border-line bg-surface pr-1 pl-2 text-xs">
      {iconFor(attachment.mime)}
      <span className="min-w-0 truncate font-medium text-fg">{attachment.name}</span>
      {attachment.sizeBytes > 0 ? (
        <span className="shrink-0 text-fg-muted tabular">{formatBytes(attachment.sizeBytes)}</span>
      ) : null}
      {onRemove ? (
        <button
          type="button"
          aria-label={t('composer.removeAttachment', { name: attachment.name })}
          onClick={onRemove}
          className="flex size-5 shrink-0 items-center justify-center rounded-sm text-fg-muted transition-colors duration-(--duration-fast) hover:bg-hover hover:text-fg"
        >
          <X strokeWidth={1.75} className="size-3" />
        </button>
      ) : (
        <span className="w-1" />
      )}
    </span>
  );
}
