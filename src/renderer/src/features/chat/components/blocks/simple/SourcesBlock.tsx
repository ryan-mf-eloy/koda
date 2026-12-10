import type { BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';

export interface SourcesBlockProps {
  block: BlockOf<'sources'>;
}

/** Numbered source chips: favicon glyph, site and title. */
export function SourcesBlock({ block }: SourcesBlockProps) {
  const { t } = useBlocksT();
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-2xs font-medium text-fg-muted">{t('sources.title')}</p>
      <ol className="flex flex-wrap gap-1.5">
        {block.sources.map((source, index) => (
          <li key={source.url} className="min-w-0">
            <a
              href={source.url}
              target="_blank"
              rel="noreferrer"
              title={source.title}
              className="group flex h-7 max-w-64 items-center gap-1.5 rounded-full border border-line bg-surface pr-2.5 pl-1 text-xs transition-colors duration-(--duration-fast) hover:border-line-strong hover:bg-raised"
            >
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-inset font-mono text-2xs text-fg-muted tabular">
                {index + 1}
              </span>
              <span
                aria-hidden
                className="flex size-3.5 shrink-0 items-center justify-center rounded-xs bg-fg text-[0.5625rem] font-semibold text-canvas uppercase"
              >
                {source.site.charAt(0)}
              </span>
              <span className="shrink-0 font-medium text-fg-secondary">{source.site}</span>
              <span className="truncate text-fg-muted group-hover:text-fg-secondary">
                {source.title}
              </span>
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}
