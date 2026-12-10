import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent, Skill } from '@/domain';
import { Field, Textarea } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { insertAt, tokenizePrompt, tokenRanges, type TextEdit } from '../lib/prompt-tokens';
import { PromptHighlight } from './PromptHighlight';
import { PromptMentionMenu } from './PromptMentionMenu';
import { PromptToolbar } from './PromptToolbar';
import { useAtomicTokens } from './use-atomic-tokens';
import { usePromptMentions } from './use-prompt-mentions';
import { useMenuPosition } from './use-menu-position';

export interface PromptFieldProps {
  value: string;
  onChange: (prompt: string) => void;
  /** Agents that can be mentioned with `@Name`. */
  agents: Agent[];
  /** Skills that can be added with `@skill:slug`. */
  skills: Skill[];
}

// The textarea and the highlight behind it share every metric, so the tokens sit under the text.
const metrics = 'px-3 pt-1.5 pb-10 text-sm leading-5 whitespace-pre-wrap wrap-break-word';

/**
 * Instructions with highlighted `@agent`, `@skill:slug` and `{{variable}}` tokens. Typing `@`
 * opens a list of agents and skills; the buttons under the text insert variables or start a
 * mention. Tokens are atomic (see `useAtomicTokens`); otherwise the textarea keeps its native
 * caret, selection and label.
 */
export function PromptField({ value, onChange, agents, skills }: PromptFieldProps) {
  const { t } = useTranslation('automations');
  const id = useId();
  const menuId = `${id}-mentions`;
  const area = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  // Until the person puts the caret somewhere, the buttons add to the end of the text.
  const placed = useRef(false);
  const [caret, setCaret] = useState(value.length);
  const menu = usePromptMentions(value, caret, agents, skills);
  const refs = useMemo(() => ({ agents, skills }), [agents, skills]);
  const segments = useMemo(() => tokenizePrompt(value, refs), [value, refs]);
  const ranges = useMemo(() => tokenRanges(segments), [segments]);
  const byId = useMemo(() => new Map(agents.map((agent) => [agent.id, agent])), [agents]);
  const { markerRef, menuRef, position } = useMenuPosition(menu.open, mirror, [value, caret]);

  // Keep the highlight scrolled with the textarea and as wide as its text (minus a scrollbar).
  useLayoutEffect(() => {
    const element = area.current;
    const behind = mirror.current;
    if (!element || !behind) return;
    const style = getComputedStyle(element);
    const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
    const scrollbar = element.offsetWidth - element.clientWidth - borders;
    behind.style.paddingRight = `${parseFloat(style.paddingRight) + Math.max(0, scrollbar)}px`;
    behind.scrollTop = element.scrollTop;
  });

  const apply = (next: TextEdit) => {
    onChange(next.text);
    setCaret(next.caret);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  const atomic = useAtomicTokens(area, value, ranges, apply);

  const insert = (snippet: string) => {
    const element = placed.current ? area.current : null;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    apply(insertAt(value, start, end, snippet));
  };

  // Dialogs listen for Esc on the document (capture), so the field claims it first while its
  // menu is open.
  const { open, dismiss } = menu;
  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.target !== area.current) return;
      event.stopPropagation();
      event.preventDefault();
      dismiss();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, dismiss]);

  return (
    <Field label={t('form.prompt')} htmlFor={id} hint={t('mentions.hint')}>
      <div className="relative rounded-md bg-surface">
        <PromptHighlight
          ref={mirror}
          segments={segments}
          agents={byId}
          markerAt={menu.open ? menu.start : null}
          markerRef={markerRef}
          className={cn(
            metrics,
            'pointer-events-none absolute inset-0 overflow-hidden border border-transparent text-fg',
          )}
        />
        <Textarea
          id={id}
          ref={area}
          value={value}
          role="combobox"
          aria-expanded={menu.open}
          aria-controls={menu.open ? menuId : undefined}
          aria-activedescendant={menu.open ? `${menuId}-${menu.activeIndex}` : undefined}
          aria-autocomplete="list"
          onChange={(event) => {
            onChange(event.target.value);
            setCaret(event.target.selectionStart);
          }}
          onFocus={() => {
            placed.current = true;
          }}
          onSelect={(event) => {
            atomic.onSelect();
            setCaret(event.currentTarget.selectionStart);
          }}
          onPointerDown={atomic.onPointerDown}
          onScroll={(event) => {
            if (mirror.current) mirror.current.scrollTop = event.currentTarget.scrollTop;
          }}
          onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
            if (!menu.onKeyDown(event, apply)) atomic.onKeyDown(event);
          }}
          placeholder={t('form.promptPlaceholder')}
          autoGrow
          minRows={4}
          maxRows={12}
          className={cn(
            metrics,
            'relative bg-transparent text-transparent caret-fg selection:bg-info/30',
          )}
        />
        <PromptToolbar className="absolute bottom-1.5 left-1.5" onInsert={insert} />
        {menu.open ? (
          <PromptMentionMenu
            ref={menuRef}
            id={menuId}
            options={menu.options}
            activeIndex={menu.activeIndex}
            position={position}
            onHover={menu.setActiveIndex}
            onChoose={(option) => {
              const next = menu.choose(option);
              if (next) apply(next);
            }}
          />
        ) : null}
      </div>
    </Field>
  );
}
