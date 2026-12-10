/**
 * Initial focus for modal surfaces (Dialog, Drawer). Internal to the primitives.
 *
 * Radix focuses the first tabbable element by default, which is the header's close button and
 * paints a focus ring on it. Instead:
 * - `auto` (default): the first form field in the body (input, textarea, select, editable),
 *   otherwise the surface itself (`tabIndex=-1`, no ring; Tab still moves into the content).
 * - `container`: always the surface itself.
 * - `first`: Radix's default, the first tabbable element.
 */
export type InitialFocus = 'auto' | 'container' | 'first';

const fieldSelector = [
  'input:not([type="hidden"]):not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[contenteditable="true"]',
  '[data-autofocus]',
].join(',');

export function handleOpenAutoFocus(
  event: Event,
  mode: InitialFocus,
  custom?: (event: Event) => void,
): void {
  custom?.(event);
  if (event.defaultPrevented || mode === 'first') return;
  const surface = event.currentTarget;
  if (!(surface instanceof HTMLElement)) return;
  event.preventDefault();
  const field = mode === 'auto' ? surface.querySelector<HTMLElement>(fieldSelector) : null;
  (field ?? surface).focus({ preventScroll: true });
}
