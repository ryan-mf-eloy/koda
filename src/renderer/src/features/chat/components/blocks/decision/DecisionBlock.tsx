import { CircleHelp } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { BlockCard } from '../BlockCard';
import type { DecisionBlockData } from '../types';
import { useBlocksT } from '../use-blocks-t';
import { useControlledBlock } from '../use-controlled-block';
import { DecisionOptions } from './DecisionOptions';
import { DecisionResolved } from './DecisionResolved';

/** How long "Undo" stays after answering. */
export const UNDO_MS = 5000;

export interface DecisionBlockProps {
  block: DecisionBlockData;
  onChange?: (next: DecisionBlockData) => void;
  /** Smaller variant for the request pinned above the composer: no details inset. */
  compact?: boolean;
}

/** The agent asks before acting. Amber accent while pending; one line once answered. */
export function DecisionBlock({ block: input, onChange, compact }: DecisionBlockProps) {
  const { t } = useBlocksT();
  const [block, update] = useControlledBlock(input, onChange);
  const [undoable, setUndoable] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const resolved = block.options.find((option) => option.id === block.resolvedOptionId);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const choose = (optionId: string) => {
    update({ ...block, resolvedOptionId: optionId });
    setUndoable(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setUndoable(false), UNDO_MS);
  };

  const undo = () => {
    window.clearTimeout(timer.current);
    setUndoable(false);
    const { resolvedOptionId: _answered, ...pending } = block;
    update(pending);
    requestAnimationFrame(() => root.current?.querySelector('button')?.focus());
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (resolved || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
      return;
    const index = Number(event.key) - 1;
    const option = Number.isInteger(index) ? block.options[index] : undefined;
    if (!option) return;
    event.preventDefault();
    choose(option.id);
  });

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    element.addEventListener('keydown', listener);
    return () => element.removeEventListener('keydown', listener);
  }, []);

  if (resolved) {
    return (
      <div ref={root}>
        <DecisionResolved
          title={block.title}
          option={resolved.label}
          danger={resolved.tone === 'danger'}
          onUndo={undoable ? undo : undefined}
        />
      </div>
    );
  }

  return (
    <BlockCard
      ref={root}
      tone="warning"
      narrow={!compact}
      role="group"
      aria-label={block.title}
      className={cn('flex flex-col', compact ? 'gap-2 p-3 pl-4' : 'gap-3 p-4 pl-5')}
    >
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-1.5 text-2xs font-medium text-warning">
          <CircleHelp strokeWidth={1.75} className="size-3.5" aria-hidden />
          {t('decision.needed')}
        </p>
        <h3 className={cn('font-medium text-fg', compact ? 'text-sm' : 'text-base')}>
          {block.title}
        </h3>
        {block.description ? (
          <p className={cn('text-sm text-fg-secondary', compact && 'line-clamp-1 text-xs')}>
            {block.description}
          </p>
        ) : null}
      </div>
      {block.details?.length && !compact ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-md border border-line bg-inset px-3 py-2.5 text-xs">
          {block.details.map((detail) => (
            <div key={detail.label} className="contents">
              <dt className="text-fg-muted">{detail.label}</dt>
              <dd className="min-w-0 text-fg-secondary">{detail.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <DecisionOptions options={block.options} onChoose={choose} compact={compact} />
    </BlockCard>
  );
}
