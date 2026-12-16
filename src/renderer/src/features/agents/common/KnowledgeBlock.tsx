import { Link2, Plus } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItem } from '@/domain';
import { runCommand, pickGrants, useDataLayer } from '@/services';
import { useIndexing } from './use-indexing';
import { KnowledgeDetails } from './KnowledgeDetails';
import { Button, FileDrop, Input, toast } from '@/design-system/primitives';
import {
  connectedSources,
  linkItem,
  normalizeUrl,
  type KnowledgeSourceBrand,
} from '../lib/knowledge';
import { ConnectSourceDialog } from './ConnectSourceDialog';
import { KnowledgeRow } from './KnowledgeRow';

import { SourceTiles } from './SourceTiles';

export interface KnowledgeBlockProps {
  items: KnowledgeItem[];
  agentId?: string;
  onChange?: (items: KnowledgeItem[]) => void;
  /** Shown instead of the list when there is nothing yet. */
  empty?: ReactNode;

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
  agentId,
  onChange,
  empty,
  size = 'md',
  showMoreSources = false,
}: KnowledgeBlockProps) {
  const { t } = useTranslation('agents');
  const headingId = useId();
  const [link, setLink] = useState('');
  const [connecting, setConnecting] = useState<KnowledgeSourceBrand | null>(null);
  const layer = useDataLayer();
  const [ref, setRef] = useState('');
  const [change, setChange] = useState<string>();
  const now = () => new Date().toISOString();
  const add = (next: KnowledgeItem[]) => onChange?.([...next, ...items]);
  const upload = useIndexing(agentId, add);
  async function pick(repo: boolean) {
    if (!agentId) return;
    try {
      const [grant] = await pickGrants(layer, { kind: 'directory' });
      if (!grant) return;
      if (repo)
        await runCommand('knowledge.addRepo', {
          agentId,
          source: { grant },
          ref: ref || undefined,
        });
      else await runCommand('knowledge.addFolder', { agentId, grant });
    } catch {
      toast({ tone: 'danger', title: t('indexing.warning') });
    }
  }

  const addLink = () => {
    const url = normalizeUrl(link);
    if (!url) return;
    if (agentId) {
      void runCommand('knowledge.addLink', { agentId, url })
        .then(() => setLink(''))
        .catch(() => undefined);
      return;
    }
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
          disabled={upload.progress !== undefined}
          onFiles={upload.stage}
        />
        {upload.progress !== undefined && (
          <div role="status">
            {t('indexing.upload', { percent: upload.progress })}
            <Button size="sm" onClick={upload.cancel}>
              {t('indexing.cancel')}
            </Button>
          </div>
        )}
        {!agentId && <p className="text-xs text-fg-muted">{t('indexing.stagedHint')}</p>}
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

      {agentId && layer.target !== 'pwa' && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void pick(false)}>
            {t('indexing.folder')}
          </Button>
          <Button size="sm" onClick={() => void pick(true)}>
            {t('indexing.local')}
          </Button>
          <Input
            size="sm"
            aria-label={t('indexing.ref')}
            value={ref}
            onChange={(event) => setRef(event.target.value)}
            placeholder={t('indexing.ref')}
          />
          <Button
            size="sm"
            disabled={!link.trim()}
            onClick={() => {
              const url = normalizeUrl(link);
              if (url)
                void runCommand('knowledge.addRepo', {
                  agentId,
                  source: { url },
                  ref: ref || undefined,
                })
                  .then(() => setLink(''))
                  .catch(() => undefined);
            }}
          >
            {t('indexing.repo')}
          </Button>
        </div>
      )}
      <section className="flex flex-col gap-2" aria-labelledby={headingId}>
        <div className="flex flex-col gap-0.5">
          <p id={headingId} className="text-sm font-medium">
            {t('knowledge.connect.title')}
          </p>
          <p className="text-xs text-fg-muted">{t('knowledge.connect.hint')}</p>
        </div>
        <SourceTiles
          connected={connectedSources(items)}
          onConnect={(brand) => {
            setChange(undefined);
            setConnecting(brand);
          }}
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
              staged={!agentId}
              onRemove={() => {
                if (agentId)
                  void runCommand('knowledge.remove', { ids: [item.id] }).catch(() => undefined);
                else onChange?.(items.filter((o) => o.id !== item.id));
              }}
              onRetry={
                agentId
                  ? () => void runCommand('knowledge.retry', { id: item.id }).catch(() => undefined)
                  : undefined
              }
            >
              {agentId && (
                <KnowledgeDetails
                  item={item}
                  change={(brand) => {
                    setChange(item.id);
                    setConnecting(brand);
                  }}
                />
              )}
            </KnowledgeRow>
          ))}
        </ul>
      )}

      {connecting && (
        <ConnectSourceDialog
          brand={connecting}
          close={() => setConnecting(null)}
          agentId={agentId}
          itemId={change}
        />
      )}
    </div>
  );
}
