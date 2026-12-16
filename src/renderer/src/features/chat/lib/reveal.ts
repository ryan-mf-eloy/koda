/** Scrolls a transcript message into view and flashes it. */
export function revealMessage(messageId: string, reducedMotion = false): boolean {
  const element = document.querySelector<HTMLElement>(
    `[data-message-id="${CSS.escape(messageId)}"]`,
  );
  if (!element) {
    const fold = document.querySelector<HTMLButtonElement>(
      `[data-folded-ids~="${CSS.escape(messageId)}"][aria-expanded="false"]`,
    );
    if (!fold) return false;
    fold.click();
    requestAnimationFrame(() => revealMessage(messageId, reducedMotion));
    return true;
  }
  element.scrollIntoView({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' });
  element.animate?.(
    [{ backgroundColor: 'var(--bg-selected)' }, { backgroundColor: 'transparent' }],
    { duration: reducedMotion ? 1 : 1400, easing: 'ease-out', delay: reducedMotion ? 0 : 250 },
  );
  return true;
}
