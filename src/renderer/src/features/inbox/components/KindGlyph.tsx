import { AtSign, CircleCheck, CircleX, GitPullRequest, Hand, Zap } from 'lucide-react';
import type { InboxKind } from '../lib/inbox-logic';
import { cn } from '@/shared/lib/cn';

const glyphs: Record<InboxKind, { icon: typeof Hand; tone: string }> = {
  decision: { icon: Hand, tone: 'bg-warning-soft text-warning' },
  finished: { icon: CircleCheck, tone: 'bg-success-soft text-success' },
  failed: { icon: CircleX, tone: 'bg-danger-soft text-danger' },
  mention: { icon: AtSign, tone: 'bg-info-soft text-info' },
  automation: { icon: Zap, tone: 'bg-hover text-fg-muted' },
  review: { icon: GitPullRequest, tone: 'bg-ai-soft text-ai' },
};

export interface KindGlyphProps {
  kind: InboxKind;
  size?: 'sm' | 'md';
  /** Accessible name; decorative when omitted. */
  label?: string;
  className?: string;
}

/** The item kind as a small tinted square: amber decision, green finished, red failed… */
export function KindGlyph({ kind, size = 'md', label, className }: KindGlyphProps) {
  const { icon: Icon, tone } = glyphs[kind];
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md',
        size === 'md' ? 'size-7' : 'size-5 rounded-sm',
        tone,
        className,
      )}
    >
      <Icon strokeWidth={1.75} className={size === 'md' ? 'size-4' : 'size-3'} />
    </span>
  );
}
