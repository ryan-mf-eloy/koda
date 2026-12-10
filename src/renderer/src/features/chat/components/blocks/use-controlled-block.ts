import { useState } from 'react';

/**
 * Interactive blocks are controlled when the parent passes `onChange` (the chat store owns
 * the block) and keep their own copy otherwise (gallery, previews).
 */
export function useControlledBlock<B>(block: B, onChange?: (next: B) => void) {
  const [local, setLocal] = useState(block);
  const current = onChange ? block : local;
  const update = (next: B) => {
    if (onChange) onChange(next);
    else setLocal(next);
  };
  return [current, update] as const;
}
