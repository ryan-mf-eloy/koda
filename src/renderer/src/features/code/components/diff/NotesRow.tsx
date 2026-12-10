import type { ReactNode } from 'react';

export interface NotesRowProps {
  children: ReactNode;
}

/** Full-width row under a diff line holding its notes and the composer. */
export function NotesRow({ children }: NotesRowProps) {
  return (
    <div className="col-span-full border-y border-line bg-canvas px-3 py-2">
      <div className="sticky left-3 flex max-w-2xl flex-col gap-2">{children}</div>
    </div>
  );
}
