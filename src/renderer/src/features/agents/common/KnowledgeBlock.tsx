import { Link2, Plus } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItem } from '@/domain';
import { brandLabel } from '@/design-system/brands';
import { Button, FileDrop, Input, toast } from '@/design-system/primitives';
import {
  connectedSources,
  fileItem,
  linkItem,
  normalizeUrl,
  sourceItem,
  type KnowledgeSourceBrand,
} from '../lib/knowledge';
import { ConnectSourceDialog } from './ConnectSourceDialog';
import { KnowledgeRow } from './KnowledgeRow';
import { forgetIndexing } from './use-indexing';
import { SourceTiles } from './SourceTiles';

export interface KnowledgeBlockProps {
  items: KnowledgeItem[];
  onChange: (items: KnowledgeItem[]) => void;
  /** Shown instead of the list when there is nothing yet. */
  empty?: ReactNode;
  /** Retry for failed items (the editor offers it; new agents have none). */
  onRetry?: (item: KnowledgeItem) => void;
  size?: 'sm' | 'md';
  /** Offer a link to Integrations after the source tiles. */
  showMoreSources?: boolean;
}

/**
 * Everything an agent can read: upload documents, add links, connect a tool as a source, and the
 * list of what is already there. Shared by agent creation and the editor's Knowledge section.
 */
export function KnowledgeBlock({
  items,
  onChange,
  empty,
  onRetry,
  size = 'md',
  showMoreSources = false,
}: KnowledgeBlockProps) {
  const { t } = useTranslation('agents');
  const headingId = useId();
  const [link, setLink] = useState('');
  const [connecting, setConnecting] = useState<KnowledgeSourceBrand | null>(null);
  const now = () => new Date().toISOString();
  const add = (next: KnowledgeItem[]) => onChange([...next, ...items]);

  const addLink = () => {
    const url = normalizeUrl(link);
    if (!url) return;
    add([linkItem(url, now())]);
    setLink('');
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <FileDrop
          size={size}
          multiple
          title={t('knowledge.dropTitle')}
          hint={t('knowledge.dropHint')}
          onFiles={(files) => add(files.map((file) => fileItem(file, now())))}
        />
        <div className="flex gap-2">
          <Input
            containerClassName="flex-1"
            leading={<Link2 strokeWidth={1.75} />}
            value={link}
            placeholder={t('knowledge.linkPlaceholder')}
            aria-label={t('knowledge.linkLabel')}
            onChange={(event) => setLink(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && addLink()}
          />
          <Button variant="secondary" icon={<Plus strokeWidth={1.75} />} onClick={addLink}>
            {t('knowledge.addLink')}
          </Button>
        </div>
      </div>

      <section className="flex flex-col gap-2" aria-labelledby={headingId}>
        <div className="flex flex-col gap-0.5">
          <p id={headingId} className="text-sm font-medium">
            {t('knowledge.connect.title')}
          </p>
          <p className="text-xs text-fg-muted">{t('knowledge.connect.hint')}</p>
        </div>
        <SourceTiles
          connected={connectedSources(items)}
          onConnect={setConnecting}
          showMore={showMoreSources}
        />
      </section>

      {items.length === 0 ? (
        empty
      ) : (
        <ul
          aria-label={t('knowledge.listLabel')}
          className="divide-y divide-line rounded-lg border border-line bg-surface"
        >
          {items.map((item) => (
            <KnowledgeRow
              key={item.id}
              item={item}
              onRemove={() => {
                forgetIndexing(item.id);
                onChange(items.filter((other) => other.id !== item.id));
              }}
              onRetry={onRetry ? () => onRetry(item) : undefined}
              onIndexed={() =>
                onChange(
                  items.map((other) =>
                    other.id === item.id
                      ? { ...other, status: 'indexed', progress: undefined }
                      : other,
                  ),
                )
              }
            />
          ))}
        </ul>
      )}

      <ConnectSourceDialog
        brand={connecting}
        onOpenChange={(open) => !open && setConnecting(null)}
        onConnect={(brand, picks) => {
          add([sourceItem(brand, picks, now())]);
          toast({
            tone: 'success',
            title: t('knowledge.connect.done', { name: brandLabel(brand) }),
          });
        }}
      />
    </div>
  );
}
