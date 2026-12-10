import { BookOpen, FileUp, ImagePlus, Link2, Plus } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton, Menu, MenuItem, MenuSub } from '@/design-system/primitives';
import { filesToAttachments, type Attachment } from '../model';
import { useChat } from '../chat-context';

export interface AddMenuProps {
  onAttach: (attachments: Attachment[]) => void;
  onAddLink: () => void;
}

/** Attachments for local files; images get an object URL for their thumbnail. */
export const attachFiles = (files: ArrayLike<File>): Attachment[] =>
  filesToAttachments(files, (file) => URL.createObjectURL(file));

/** The composer's `+`: upload a file or image, add a link, or attach from the agent's knowledge. */
export function AddMenu({ onAttach, onAddLink }: AddMenuProps) {
  const { t } = useTranslation('chat');
  const { lead } = useChat();
  const fileInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const knowledge = lead?.knowledge.filter((item) => item.kind !== 'folder') ?? [];

  const onFiles = (files: FileList | null) => {
    if (files?.length) onAttach(attachFiles(files));
  };

  return (
    <>
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          onFiles(event.target.files);
          event.target.value = '';
        }}
      />
      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          onFiles(event.target.files);
          event.target.value = '';
        }}
      />
      <Menu
        side="top"
        trigger={
          <IconButton label={t('composer.add')} size="md">
            <Plus strokeWidth={1.75} />
          </IconButton>
        }
      >
        <MenuItem icon={<FileUp strokeWidth={1.75} />} onSelect={() => fileInput.current?.click()}>
          {t('composer.uploadFile')}
        </MenuItem>
        <MenuItem
          icon={<ImagePlus strokeWidth={1.75} />}
          onSelect={() => imageInput.current?.click()}
        >
          {t('composer.addImage')}
        </MenuItem>
        <MenuItem icon={<Link2 strokeWidth={1.75} />} onSelect={onAddLink}>
          {t('composer.addLink')}
        </MenuItem>
        <MenuSub label={t('composer.fromKnowledge')} icon={<BookOpen strokeWidth={1.75} />}>
          {knowledge.length ? (
            knowledge.map((item) => (
              <MenuItem
                key={item.id}
                onSelect={() =>
                  onAttach([
                    {
                      name: item.name,
                      sizeBytes: item.sizeBytes ?? 0,
                      mime: item.kind === 'link' ? 'text/uri-list' : 'application/octet-stream',
                    },
                  ])
                }
              >
                {item.name}
              </MenuItem>
            ))
          ) : (
            <MenuItem disabled>{t('composer.noKnowledge')}</MenuItem>
          )}
        </MenuSub>
      </Menu>
    </>
  );
}
