import { useEffect, type RefObject } from 'react';
import { subscribePointer } from './pointer-store';

const MAX_GAZE = 1.5;
const GAZE_RANGE = 280;

/**
 * Keeps an animated mascot "alive" without re-rendering it:
 * pupils glance toward the pointer (CSS vars), loops pause when offscreen or when the user is still.
 */
export function useMascotLife(
  ref: RefObject<SVGSVGElement | null>,
  { enabled, gaze }: { enabled: boolean; gaze: boolean },
): void {
  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled) return;

    const unsubscribe = subscribePointer(({ x, y, active, known }) => {
      element.dataset['still'] = active ? 'false' : 'true';
      if (!gaze || !known) return;
      const rect = element.getBoundingClientRect();
      const dx = x - (rect.left + rect.width / 2);
      const dy = y - (rect.top + rect.height * 0.45);
      const distance = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, distance / GAZE_RANGE) * MAX_GAZE;
      element.style.setProperty('--km-gx', ((dx / distance) * reach).toFixed(2));
      element.style.setProperty('--km-gy', ((dy / distance) * reach * 0.8).toFixed(2));
    });

    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        element.dataset['offscreen'] = entry?.isIntersecting ? 'false' : 'true';
      });
      observer.observe(element);
    }

    return () => {
      unsubscribe();
      observer?.disconnect();
      element.style.removeProperty('--km-gx');
      element.style.removeProperty('--km-gy');
    };
  }, [ref, enabled, gaze]);
}
