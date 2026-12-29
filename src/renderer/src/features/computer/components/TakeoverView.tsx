import { useId, useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Kbd } from '@/design-system/primitives';
import { useTakeoverInput } from '../hooks/use-takeover-input';
import { usePictures } from '../hooks/use-pictures';
import { useShown } from '../hooks/use-shown';
import { formatClock } from '../lib/clock';
import type { Picture } from '../lib/picture';
import { PictureFrame } from './PictureFrame';

export interface TakeoverViewProps {
  sessionId: string;
  /** Gets the focus when the person gives the keyboard back: the "I'm done" button. */
  doneRef: RefObject<HTMLButtonElement | null>;
}

/** The page in the hands of the person (L23 §5.8). The first window has it, the others its time. */
export function TakeoverView({ sessionId, doneRef }: TakeoverViewProps) {
  const { t, i18n } = useTranslation('computer');
  const root = useRef<HTMLElement>(null);
  useShown(root);
  const hint = useId();
  const { picture, ended } = usePictures('computer.takeover.view', sessionId);
  const time = picture ? formatClock(picture.at, i18n.language) : undefined;
  const elsewhere = picture !== undefined && picture.jpeg === null;
  return (
    <section ref={root} aria-label={t('takeover.title')} className="flex flex-col gap-2">
      <PictureFrame
        picture={picture}
        alt=""
        empty={
          elsewhere
            ? t('takeover.elsewhere', { time })
            : t(ended === 'failed' ? 'live.failed' : ended ? 'live.over' : 'live.waiting')
        }
      >
        {picture && !elsewhere ? (
          <Surface sessionId={sessionId} picture={picture} doneRef={doneRef} describedBy={hint} />
        ) : null}
      </PictureFrame>
      <div id={hint} className="flex flex-col gap-1 text-xs text-fg-secondary">
        <p>{t('takeover.records')}</p>
        {elsewhere ? null : (
          <p>
            {t('takeover.keyboard')} <Kbd keys={['shift', 'escape']} className="align-middle" />{' '}
            <span className="sr-only">{t('takeover.chord')}</span>
            {time ? <span className="text-fg-muted">· {t('live.pictureAt', { time })}</span> : null}
          </p>
        )}
      </div>
    </section>
  );
}

function Surface({
  sessionId,
  picture,
  doneRef,
  describedBy,
}: TakeoverViewProps & { picture: Picture; describedBy: string }) {
  const { t } = useTranslation('computer');
  const ref = useRef<HTMLTextAreaElement>(null);
  useTakeoverInput({
    ref,
    computerSessionId: sessionId,
    size: picture,
    onRelease: () => doneRef.current?.focus(),
  });
  // A text field, for input methods and paste. What it gets is sent on and taken out at once.
  return (
    <textarea
      ref={ref}
      aria-label={t('takeover.surface')}
      aria-describedby={describedBy}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      className="absolute inset-0 size-full cursor-default resize-none rounded-md bg-transparent text-transparent caret-transparent outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
    />
  );
}
