import { ArrowUpRight, Blocks, Check, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { BrandIcon, brandLabel } from '@/design-system/brands';
import { cn } from '@/shared/lib/cn';
import { knowledgeSources, type KnowledgeSourceBrand } from '../lib/knowledge';

export interface SourceTilesProps {
  connected: Set<KnowledgeSourceBrand>;
  onConnect: (brand: KnowledgeSourceBrand) => void;
  /** Ends the row with a link to Integrations (not offered mid-creation, where it would lose the form). */
  showMore?: boolean;
}

/** The brand's colour logo on a light chip, so dark marks (GitHub, Notion) read in both themes. */
function Logo({ brand }: { brand: KnowledgeSourceBrand }) {
  return (
    <span
      data-theme="light"
      className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-raised text-fg shadow-sm ring-1 ring-line"
    >
      <BrandIcon brand={brand} size={18} label={null} color />
    </span>
  );
}

/** "Connect a source": one tile per tool, showing Connect or Connected. */
export function SourceTiles({ connected, onConnect, showMore = false }: SourceTilesProps) {
  const { t } = useTranslation('agents');
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {knowledgeSources.map((brand) => {
        const on = connected.has(brand);
        const body = (
          <>
            <Logo brand={brand} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium text-fg">{brandLabel(brand)}</span>
              <span
                className={cn(
                  'flex items-center gap-1 text-xs',
                  on ? 'text-success' : 'text-fg-muted',
                )}
              >
                {on ? (
                  <Check aria-hidden strokeWidth={2} className="size-3" />
                ) : (
                  <Plus aria-hidden strokeWidth={2} className="size-3" />
                )}
                {on ? t('knowledge.connect.connected') : t('knowledge.connect.action')}
              </span>
            </span>
          </>
        );
        return (
          <li key={brand}>
            {on ? (
              <div className="flex h-14 items-center gap-2.5 rounded-lg border border-line bg-surface px-2.5">
                {body}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onConnect(brand)}
                className={cn(
                  'flex h-14 w-full items-center gap-2.5 rounded-lg border border-line bg-surface px-2.5 text-left outline-none',
                  'transition-colors duration-(--duration-fast) hover:border-line-strong hover:bg-hover',
                  'focus-visible:outline-2 focus-visible:outline-ring',
                )}
              >
                {body}
              </button>
            )}
          </li>
        );
      })}
      {showMore ? (
        <li>
          <Link
            to="/integrations"
            className={cn(
              'flex h-14 items-center gap-2.5 rounded-lg border border-dashed border-line px-2.5 outline-none',
              'transition-colors duration-(--duration-fast) hover:border-line-strong hover:bg-hover',
              'focus-visible:outline-2 focus-visible:outline-ring',
            )}
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-inset text-fg-muted">
              <Blocks aria-hidden strokeWidth={1.75} className="size-4" />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium text-fg">
                {t('knowledge.connect.more')}
              </span>
              <span className="flex items-center gap-1 text-xs text-fg-muted">
                {t('knowledge.connect.moreHint')}
                <ArrowUpRight aria-hidden strokeWidth={2} className="size-3" />
              </span>
            </span>
          </Link>
        </li>
      ) : null}
    </ul>
  );
}
