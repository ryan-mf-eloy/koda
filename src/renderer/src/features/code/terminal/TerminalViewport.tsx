import { useEffect, useRef } from 'react';
import type { TerminalSession } from '@/domain';
import { Caret } from '@/design-system/motion';
import { cn } from '@/shared/lib/cn';

export interface TerminalViewportProps {
  session: TerminalSession;
  branch: string;
  active: boolean;
  className?: string;
}

const tones = {
  output: 'text-fg-secondary',
  error: 'text-danger',
  success: 'text-success',
} as const;

/** A read-only terminal: colored prompts and output, blinking cursor when active. */
export function TerminalViewport({ session, branch, active, className }: TerminalViewportProps) {
  const ref = useRef<HTMLDivElement>(null);
  const last = session.lines[session.lines.length - 1];
  const endsWithPrompt = last?.kind === 'prompt' && last.text === '';

  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [session.lines.length]);

  const prompt = (
    <>
      <span className="text-success">➜</span> <span className="text-info">{session.cwd}</span>{' '}
      <span className="text-ai">({branch})</span> <span className="text-fg-muted">$</span>{' '}
    </>
  );

  return (
    <div
      ref={ref}
      role="log"
      aria-label={session.title}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrollable logs must be keyboard-scrollable
      tabIndex={0}
      className={cn('overflow-auto bg-inset p-4 font-mono text-xs leading-5', className)}
    >
      {session.lines.map((line, index) =>
        line.kind === 'prompt' ? (
          index === session.lines.length - 1 && endsWithPrompt ? null : (
            <div key={index} className="whitespace-pre-wrap">
              {prompt}
              <span className="text-fg">{line.text}</span>
            </div>
          )
        ) : (
          <div key={index} className={cn('whitespace-pre-wrap', tones[line.kind])}>
            {line.text || ' '}
          </div>
        ),
      )}
      {session.running ? null : (
        <div className="whitespace-pre-wrap">
          {prompt}
          {active ? <Caret className="text-fg" /> : null}
        </div>
      )}
      {session.running && active ? <Caret className="text-fg-muted" /> : null}
    </div>
  );
}
