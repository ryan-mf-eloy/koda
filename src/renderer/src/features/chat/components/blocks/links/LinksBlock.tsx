import { ChevronDown, Link2, Play } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LinkPreview } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { BlockCard, BlockCardHeader } from '../BlockCard';
import type { BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';
import { LinkFavicon } from './LinkFavicon';
import { linkMeta } from './link-meta';

/** Rows shown before "Show N more". */
export const LINKS_VISIBLE = 3;

export interface LinksBlockProps {
  block: BlockOf<'links'>;
}

/** Several links as one tidy stack of rows: favicon, title, meta, thumbnail. */
export function LinksBlock({ block }: LinksBlockProps) {
  const { t } = useBlocksT();
  const [all, setAll] = useState(false);
  const hidden = block.links.length - LINKS_VISIBLE;
  const shown = all || hidden <= 1 ? block.links : block.links.slice(0, LINKS_VISIBLE);

  return (
    <BlockCard narrow>
      <BlockCardHeader
        icon={<Link2 />}
        title={t('links.title')}
        meta={t('links.count', { count: block.links.length })}
      />
      <ul className="flex flex-col p-1.5 pt-1">
        {shown.map((link) => (
          <LinkRow key={link.url} link={link} />
        ))}
      </ul>
      {hidden > 1 ? (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll((value) => !value)}
          className="mx-1.5 mb-1.5 flex h-8 w-[calc(100%-0.75rem)] items-center justify-center gap-1 rounded-md text-xs font-medium text-fg-muted transition-colors duration-(--duration-fast) hover:bg-hover hover:text-fg"
        >
          {all ? t('links.showLess') : t('links.showMore', { count: hidden })}
          <ChevronDown
            strokeWidth={1.75}
            aria-hidden
            className={cn(
              'size-3.5 transition-transform duration-(--duration-base)',
              all && 'rotate-180',
            )}
          />
        </button>
      ) : null}
    </BlockCard>
  );
}

function LinkRow({ link }: { link: LinkPreview }) {
  const { i18n } = useTranslation();
  return (
    <li>
      <a
        href={link.url}
        target="_blank"
        rel="noreferrer"
        className="group flex items-center gap-3 rounded-lg px-2.5 py-2 outline-none transition-colors duration-(--duration-fast) hover:bg-hover focus-visible:ring-2 focus-visible:ring-line-strong"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-inset">
          <LinkFavicon link={link} size={16} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium text-fg">{link.title}</span>
          <span className="truncate text-xs text-fg-muted">{linkMeta(link, i18n.language)}</span>
        </span>
        {link.image ? (
          <span className="relative h-9 w-14 shrink-0 overflow-hidden rounded-md bg-inset">
            <img src={link.image} alt="" className="size-full object-cover" />
            {link.video ? (
              <span className="absolute inset-0 flex items-center justify-center bg-canvas/30">
                <Play strokeWidth={1.75} className="size-3.5 text-fg" fill="currentColor" />
              </span>
            ) : null}
          </span>
        ) : null}
      </a>
    </li>
  );
}
