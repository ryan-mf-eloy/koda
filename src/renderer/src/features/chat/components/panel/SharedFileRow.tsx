import { useTranslation } from 'react-i18next';
import { formatBytes, formatRelative } from '@/shared/lib/format';
import { middleTruncate } from '../blocks/simple/file-kind';
import { FileMark } from '../blocks/simple/FileMark';
import type { SharedFile } from './shared-files';

export interface SharedFileRowProps {
  file: SharedFile;
  onOpen: () => void;
  /** Accessible name of the row's action ("Open q4-roadmap.xlsx"). */
  label: string;
}

/** One shared file: a real thumbnail for images or the format mark, then name and size · time. */
export function SharedFileRow({ file, onOpen, label }: SharedFileRowProps) {
  const { i18n } = useTranslation('chat');
  const meta = [
    file.detail,
    file.sizeBytes ? formatBytes(file.sizeBytes, i18n.language) : null,
    formatRelative(file.at, new Date(), i18n.language),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      className="group flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-hover"
    >
      {file.kind === 'image' && file.url ? (
        <span className="size-9 shrink-0 overflow-hidden rounded-md bg-inset ring-1 ring-line ring-inset">
          <img src={file.url} alt="" className="size-full object-cover" />
        </span>
      ) : (
        <FileMark
          name={file.name}
          mime={file.kind === 'link' ? 'text/uri-list' : (file.mime ?? '')}
          size="md"
        />
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm text-fg" title={file.name}>
          {file.kind === 'link' ? file.name : middleTruncate(file.name, 34)}
        </span>
        <span className="truncate text-xs text-fg-muted tabular">{meta}</span>
      </span>
    </button>
  );
}
