import { Sparkles } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, SegmentedControl, toast } from '@/design-system/primitives';
import { Shimmer } from '@/design-system/motion';
import { cn } from '@/shared/lib/cn';
import { formatTokens } from '@/shared/lib/format';
import { improveInstructions } from '../lib/improve';
import { estimateTokens } from '../lib/tokens';
import { Markdown } from './Markdown';

export interface InstructionsEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** Extra controls at the end of the toolbar (e.g. version history). */
  toolbarExtra?: ReactNode;
  minHeightClassName?: string;
  invalid?: boolean;
  id?: string;
}

const THINK_MS = 1400;

/** Mono markdown editor with Edit/Preview, a token estimate and a simulated "Improve with AI". */
export function InstructionsEditor({
  value,
  onChange,
  toolbarExtra,
  minHeightClassName = 'min-h-72',
  invalid = false,
  id,
}: InstructionsEditorProps) {
  const { t, i18n } = useTranslation('agents');
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [improving, setImproving] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const improve = () => {
    const before = value;
    setImproving(true);
    timer.current = window.setTimeout(() => {
      setImproving(false);
      onChange(improveInstructions(before));
      toast({
        tone: 'success',
        title: t('instructions.improved'),
        description: t('instructions.improvedHint'),
        action: { label: t('common:actions.undo'), onClick: () => onChange(before) },
      });
    }, THINK_MS);
  };

  return (
    <div
      className={cn(
        'flex flex-col overflow-hidden rounded-lg border bg-surface transition-colors duration-(--duration-fast)',
        invalid ? 'border-danger-line' : 'border-line focus-within:border-line-strong',
      )}
    >
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-2">
        <SegmentedControl
          size="sm"
          value={mode}
          onValueChange={setMode}
          aria-label={t('instructions.mode')}
          options={[
            { value: 'edit', label: t('instructions.edit') },
            { value: 'preview', label: t('instructions.preview') },
          ]}
        />
        <span className="text-xs text-fg-muted tabular">
          {t('instructions.tokens', { value: formatTokens(estimateTokens(value), i18n.language) })}
        </span>
        <span className="flex-1" />
        {toolbarExtra}
        <Button
          size="sm"
          variant="ghost"
          icon={<Sparkles strokeWidth={1.75} className="text-ai" />}
          onClick={improve}
          disabled={improving}
        >
          {t('instructions.improve')}
        </Button>
      </div>
      <div className={cn('relative', minHeightClassName)}>
        {mode === 'edit' ? (
          <textarea
            id={id}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            spellCheck={false}
            aria-label={t('instructions.title')}
            aria-invalid={invalid || undefined}
            readOnly={improving}
            placeholder={t('instructions.placeholder')}
            className={cn(
              'absolute inset-0 size-full resize-none bg-transparent px-4 py-3 font-mono text-xs leading-5 text-fg outline-none placeholder:text-fg-faint',
              improving && 'opacity-40',
            )}
          />
        ) : (
          <div className="absolute inset-0 overflow-auto px-4 py-3">
            <Markdown>{value || t('instructions.empty')}</Markdown>
          </div>
        )}
        {improving ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="flex animate-fade-up items-center gap-2 rounded-full border border-ai-line bg-overlay px-3 py-1.5 text-sm shadow-md">
              <Sparkles strokeWidth={1.75} className="size-4 text-ai" />
              <Shimmer>{t('instructions.improving')}</Shimmer>
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
