import { Link2, Plus, RotateCw, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItem } from '@/domain';
import { Button, EmptyState, FileDrop, IconButton, Input, Meter } from '@/design-system/primitives';
import { formatBytes } from '@/shared/lib/format';
import { useDraft } from '../store/draft-context';
import { KnowledgeKindIcon } from '../common/KnowledgeKindIcon';
import { KnowledgeStatus } from '../common/KnowledgeStatus';
import { SectionFrame } from './SectionFrame';

const QUOTA = 1024 ** 3;

export function KnowledgeSection() {
  const { t } = useTranslation('agents');
  const items = useDraft((state) => state.draft.knowledge);
  const set = useDraft((state) => state.set);
  const [link, setLink] = useState('');
  const used = items.reduce((sum, item) => sum + (item.sizeBytes ?? 0), 0);
  const now = () => new Date().toISOString();

  const add = (next: KnowledgeItem[]) => set('knowledge', [...next, ...items]);
  const addLink = () => {
    const value = link.trim();
    if (!value) return;
    const url = /^https?:\/\//.test(value) ? value : `https://${value}`;
    add([
      {
        id: `kn-${Date.now().toString(36)}`,
        kind: 'link',
        name: url.replace(/^https?:\/\//, ''),
        location: url,
        status: 'indexing',
        progress: 0.08,
        addedAt: now(),
      },
    ]);
    setLink('');
  };

  return (
    <SectionFrame section="knowledge">
      <FileDrop
        multiple
        title={t('knowledge.dropTitle')}
        hint={t('knowledge.dropHint')}
        onFiles={(files) =>
          add(
            files.map((file, i) => ({
              id: `kn-${Date.now().toString(36)}-${i}`,
              kind: 'file',
              name: file.name,
              location: `~/Koda/knowledge/${file.name}`,
              sizeBytes: file.size,
              status: 'indexing',
              progress: 0.12,
              addedAt: now(),
            })),
          )
        }
      />
      <div className="flex gap-2">
        <Input
          containerClassName="flex-1"
          leading={<Link2 strokeWidth={1.75} />}
          value={link}
          placeholder={t('knowledge.linkPlaceholder')}
          onChange={(event) => setLink(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && addLink()}
        />
        <Button variant="secondary" icon={<Plus strokeWidth={1.75} />} onClick={addLink}>
          {t('knowledge.addLink')}
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          size="sm"
          className="rounded-lg border border-dashed border-line"
          title={t('knowledge.emptyTitle')}
          description={t('knowledge.emptyHint')}
        />
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {items.map((item) => (
            <li key={item.id} className="flex min-h-12 items-center gap-3 px-3 py-2">
              <KnowledgeKindIcon kind={item.kind} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm">{item.name}</span>
                <span className="truncate font-mono text-2xs text-fg-muted" title={item.location}>
                  {item.location}
                </span>
              </div>
              <span className="w-16 shrink-0 text-right text-xs text-fg-muted tabular">
                {item.sizeBytes ? formatBytes(item.sizeBytes) : '—'}
              </span>
              <div className="flex w-28 shrink-0 justify-end">
                {item.status === 'failed' ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-danger"
                    icon={<RotateCw strokeWidth={1.75} />}
                    onClick={() =>
                      set(
                        'knowledge',
                        items.map((other) =>
                          other.id === item.id
                            ? { ...other, status: 'indexing', progress: 0.05 }
                            : other,
                        ),
                      )
                    }
                  >
                    {t('common:actions.retry')}
                  </Button>
                ) : (
                  <KnowledgeStatus item={item} />
                )}
              </div>
              <IconButton
                size="sm"
                label={t('knowledge.removeNamed', { name: item.name })}
                onClick={() =>
                  set(
                    'knowledge',
                    items.filter((other) => other.id !== item.id),
                  )
                }
              >
                <X strokeWidth={1.75} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between text-xs text-fg-muted tabular">
          <span>{t('knowledge.storage')}</span>
          <span>
            {t('knowledge.storageOf', { used: formatBytes(used), total: formatBytes(QUOTA) })}
          </span>
        </div>
        <Meter value={used / QUOTA} aria-label={t('knowledge.storage')} />
      </div>
    </SectionFrame>
  );
}
