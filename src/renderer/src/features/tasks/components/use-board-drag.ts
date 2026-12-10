import { animate, useMotionValue, type MotionValue } from 'motion/react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import type { TaskStatus } from '@/domain';
import { duration, ease } from '@/design-system/tokens';

export interface DragState {
  taskId: string;
  width: number;
  height: number;
  /** Column under the pointer, if any. */
  overStatus: TaskStatus | null;
  /** Card the placeholder sits before; null = end of the column. */
  beforeId: string | null;
  /** True while the lifted card glides into its slot after release. */
  settling: boolean;
}

interface Pending {
  taskId: string;
  pointerId: number;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  status: TaskStatus;
  nextId: string | null;
}

export interface BoardDrag {
  drag: DragState | null;
  x: MotionValue<number>;
  y: MotionValue<number>;
  registerColumn: (status: TaskStatus) => (element: HTMLElement | null) => void;
  startPointer: (
    taskId: string,
    status: TaskStatus,
  ) => (event: ReactPointerEvent<HTMLElement>) => void;
  /** True during and right after a drag, so the card's click doesn't open it. */
  consumeClick: () => boolean;
}

const THRESHOLD = 5;
const EDGE = 56;

/** Finds the column under the pointer and the card the drop slot should precede. */
function hitTest(
  columns: Map<TaskStatus, HTMLElement>,
  x: number,
  y: number,
  draggedId: string,
): { overStatus: TaskStatus | null; beforeId: string | null } {
  for (const [status, element] of columns) {
    const rect = element.getBoundingClientRect();
    if (x < rect.left || x > rect.right) continue;
    const cards = element.querySelectorAll<HTMLElement>('[data-task-card]');
    for (const card of cards) {
      if (card.dataset.taskId === draggedId) continue;
      const box = card.getBoundingClientRect();
      if (y < box.top + box.height / 2)
        return { overStatus: status, beforeId: card.dataset.taskId! };
    }
    return { overStatus: status, beforeId: null };
  }
  return { overStatus: null, beforeId: null };
}

/**
 * Pointer-driven drag and drop for the board. A card lifts after the pointer moves 5px,
 * follows it in a fixed overlay, and a placeholder marks the drop slot. Esc cancels.
 */
export function useBoardDrag(
  scroller: RefObject<HTMLElement | null>,
  onDrop: (taskId: string, status: TaskStatus, beforeId: string | null) => void,
  reduced: boolean,
): BoardDrag {
  const [drag, setDrag] = useState<DragState | null>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const pending = useRef<Pending | null>(null);
  const active = useRef(false);
  const target = useRef<{ overStatus: TaskStatus | null; beforeId: string | null }>({
    overStatus: null,
    beforeId: null,
  });
  const clickBlocked = useRef(false);
  const columns = useRef(new Map<TaskStatus, HTMLElement>());
  const dropRef = useRef(onDrop);

  useEffect(() => {
    dropRef.current = onDrop;
  }, [onDrop]);

  const registerColumn = useCallback(
    (status: TaskStatus) => (element: HTMLElement | null) => {
      if (element) columns.current.set(status, element);
      else columns.current.delete(status);
    },
    [],
  );

  const startPointer = useCallback(
    (taskId: string, status: TaskStatus) => (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || active.current) return;
      if ((event.target as HTMLElement).closest('[data-no-drag]')) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const next =
        event.currentTarget.parentElement?.nextElementSibling?.querySelector<HTMLElement>(
          '[data-task-card]',
        );
      pending.current = {
        taskId,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        offsetX: event.clientX - rect.left,
        offsetY: event.clientY - rect.top,
        width: rect.width,
        height: rect.height,
        status,
        nextId: next?.dataset.taskId ?? null,
      };
    },
    [],
  );

  useEffect(() => {
    const finish = () => {
      pending.current = null;
      active.current = false;
      document.body.style.removeProperty('cursor');
      document.body.style.removeProperty('user-select');
    };

    const onMove = (event: PointerEvent) => {
      const p = pending.current;
      if (!p || event.pointerId !== p.pointerId) return;
      if (!active.current) {
        if (Math.hypot(event.clientX - p.startX, event.clientY - p.startY) < THRESHOLD) return;
        active.current = true;
        clickBlocked.current = true;
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
        target.current = { overStatus: p.status, beforeId: p.nextId };
        setDrag({
          taskId: p.taskId,
          width: p.width,
          height: p.height,
          overStatus: p.status,
          beforeId: p.nextId,
          settling: false,
        });
      }
      x.set(event.clientX - p.offsetX);
      y.set(event.clientY - p.offsetY);

      const board = scroller.current;
      if (board) {
        const rect = board.getBoundingClientRect();
        if (event.clientX > rect.right - EDGE) board.scrollLeft += 12;
        else if (event.clientX < rect.left + EDGE) board.scrollLeft -= 12;
      }

      const hit = hitTest(columns.current, event.clientX, event.clientY, p.taskId);
      if (
        hit.overStatus !== target.current.overStatus ||
        hit.beforeId !== target.current.beforeId
      ) {
        target.current = hit;
        setDrag((current) => (current ? { ...current, ...hit } : current));
      }
    };

    const onUp = (event: PointerEvent) => {
      const p = pending.current;
      if (!p || event.pointerId !== p.pointerId) return;
      if (!active.current) {
        finish();
        return;
      }
      const { overStatus, beforeId } = target.current;
      finish();
      // The click that follows this pointerup belongs to the drag, not to the card.
      window.setTimeout(() => {
        clickBlocked.current = false;
      }, 0);
      if (!overStatus) {
        setDrag(null);
        return;
      }
      const slot = columns.current
        .get(overStatus)
        ?.querySelector<HTMLElement>('[data-drop-placeholder]')
        ?.getBoundingClientRect();
      const commit = () => {
        setDrag(null);
        dropRef.current(p.taskId, overStatus, beforeId);
      };
      if (!slot || reduced) {
        commit();
        return;
      }
      setDrag((current) => (current ? { ...current, settling: true } : current));
      const transition = { duration: duration.base, ease: ease.out };
      void animate(x, slot.left, transition);
      void animate(y, slot.top, transition).then(commit);
    };

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !active.current) return;
      event.preventDefault();
      finish();
      setDrag(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('keydown', onKey, true);
      finish();
    };
  }, [scroller, x, y, reduced]);

  const consumeClick = useCallback(() => clickBlocked.current, []);

  return { drag, x, y, registerColumn, startPointer, consumeClick };
}
