import { useState } from 'react';
import type { MediaItem, MessageAttachment } from '@/domain';
import { Lightbox } from '../blocks/media/Lightbox';
import { isImageAttachment } from '../model';
import { AttachmentChip } from './AttachmentChip';
import { ImageTile } from './ImageTile';

export interface ComposerAttachmentsProps {
  attachments: MessageAttachment[];
  onRemove: (index: number) => void;
}

/** What is about to be sent, above the text: image thumbnails first, then file chips. */
export function ComposerAttachments({ attachments, onRemove }: ComposerAttachmentsProps) {
  const [open, setOpen] = useState<number | null>(null);
  const indexed = attachments.map((attachment, index) => ({ attachment, index }));
  const images = indexed.filter(({ attachment }) => isImageAttachment(attachment));
  const files = indexed.filter(({ attachment }) => !isImageAttachment(attachment));
  const media: MediaItem[] = images.map(({ attachment, index }) => ({
    id: `composer-${index}`,
    src: attachment.url ?? '',
    alt: attachment.name,
    width: attachment.width ?? 1200,
    height: attachment.height ?? 800,
  }));

  return (
    <div className="flex flex-col gap-2 px-3 pt-3">
      {images.length ? (
        <div className="flex flex-wrap gap-2">
          {images.map(({ attachment, index }, position) => (
            <ImageTile
              key={attachment.url ?? index}
              attachment={attachment}
              onOpen={() => setOpen(position)}
              onRemove={() => onRemove(index)}
            />
          ))}
        </div>
      ) : null}
      {files.length ? (
        <div className="flex flex-wrap gap-1.5">
          {files.map(({ attachment, index }) => (
            <AttachmentChip
              key={`${attachment.name}-${index}`}
              attachment={attachment}
              onRemove={() => onRemove(index)}
            />
          ))}
        </div>
      ) : null}
      <Lightbox images={media} index={open} onIndexChange={setOpen} />
    </div>
  );
}
