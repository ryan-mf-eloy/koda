import { ChevronLeft, ChevronRight, LocateFixed } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { AgentAvatar } from '@/design-system/mascots';
import { fadeUp, useVariants } from '@/design-system/motion';
import { IconButton } from '@/design-system/primitives';
import type { Message } from '@/domain';
import { useReducedMotion } from '@/shared/preferences';
import { pendingRequests, type PendingBlock } from '../model';
import { revealMessage } from '../model';
import { useChatStore } from '../model';
import { DecisionBlock, FormBlock } from '../blocks';
import { useChat } from '../chat-context';
import { PendingFormSummary } from './PendingFormSummary';
import { composerInputId } from '../composer/Composer';

const EMPTY: Message[] = [];

export interface PendingRequestCardProps {
  ref?: Ref<HTMLDivElement>;
}

/** Unanswered decisions and forms, one at a time, pinned above the composer. */
export function PendingRequestCard({ ref }: PendingRequestCardProps) {
  const { t } = useTranslation('chat');
  const { conversation, agentById } = useChat();
  const reduced = useReducedMotion();
  const variants = useVariants(fadeUp);
  const messages = useChatStore((state) => state.chats[conversation.id]?.messages ?? EMPTY);
  const pending = useMemo(() => pendingRequests(messages), [messages]);
  const [cursor, setCursor] = useState(0);
  const [openForm, setOpenForm] = useState<string | null>(null);
  const index = Math.min(cursor, Math.max(0, pending.length - 1));
  const current = pending[index];
  const local = useRef<HTMLDivElement | null>(null);

  const answer = (next: PendingBlock) => {
    if (!current) return;
    useChatStore
      .getState()
      .updateBlock(conversation.id, current.messageId, current.blockIndex, next);
  };

  useEffect(() => {
    const element = local.current;
    if (!element || !current) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.defaultPrevented || target.closest('input, textarea, select, [contenteditable]'))
        return;
      const block = current.block;
      const digit = Number(event.key);
      if (
        block.type === 'decision' &&
        Number.isInteger(digit) &&
        digit >= 1 &&
        digit <= block.options.length
      ) {
        event.preventDefault();
        answer({ ...block, resolvedOptionId: block.options[digit - 1]?.id });
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        setCursor(
          (c) => (c + (event.key === 'ArrowRight' ? 1 : -1) + pending.length) % pending.length,
        );
      } else if (event.key === 'Escape') {
        document.getElementById(composerInputId(conversation.id))?.focus();
      }
    };
    element.addEventListener('keydown', onKeyDown);
    return () => element.removeEventListener('keydown', onKeyDown);
  });

  if (!current) return null;
  const agent = agentById(current.agentId);
  const name = agent?.name ?? conversation.title;
  const label =
    current.block.type === 'decision'
      ? t('pending.decision', { name })
      : t('pending.form', { name });

  const setRefs = (node: HTMLDivElement | null) => {
    local.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };

  return (
    <motion.div
      ref={setRefs}
      tabIndex={-1}
      variants={variants}
      initial="hidden"
      animate="visible"
      exit="exit"
      aria-label={label}
      className="flex flex-col gap-1 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-hover"
    >
      <div className="flex h-7 items-center gap-2 pl-1">
        {agent ? (
          <AgentAvatar
            agent={{ ...agent, mood: 'waiting' }}
            size="sm"
            label={null}
            animated={false}
          />
        ) : null}
        <span className="min-w-0 truncate text-xs font-medium text-fg-secondary">{label}</span>
        {pending.length > 1 ? (
          <span className="shrink-0 text-xs text-fg-muted tabular">
            {t('pending.position', { index: index + 1, total: pending.length })}
          </span>
        ) : null}
        <div className="flex-1" />
        <IconButton
          label={t('pending.show')}
          size="sm"
          onClick={() => revealMessage(current.messageId, reduced)}
        >
          <LocateFixed strokeWidth={1.75} />
        </IconButton>
        {pending.length > 1 ? (
          <>
            <IconButton
              label={t('pending.previous')}
              size="sm"
              onClick={() => setCursor((index - 1 + pending.length) % pending.length)}
            >
              <ChevronLeft strokeWidth={1.75} />
            </IconButton>
            <IconButton
              label={t('pending.next')}
              size="sm"
              onClick={() => setCursor((index + 1) % pending.length)}
            >
              <ChevronRight strokeWidth={1.75} />
            </IconButton>
          </>
        ) : null}
      </div>
      <div
        key={current.key}
        className="max-h-[40vh] overflow-y-auto rounded-lg bg-canvas shadow-md"
      >
        {current.block.type === 'decision' ? (
          <DecisionBlock block={current.block} onChange={answer} compact />
        ) : openForm === current.key ? (
          <FormBlock block={current.block} onChange={answer} compact />
        ) : (
          <PendingFormSummary block={current.block} onOpen={() => setOpenForm(current.key)} />
        )}
      </div>
    </motion.div>
  );
}
