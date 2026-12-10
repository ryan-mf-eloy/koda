import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

export interface GlyphProps {
  children: ReactNode;
  size: number;
  label?: string;
  className?: string;
}

/** 16px-grid SVG frame shared by provider and brand icons. */
export function Glyph({ children, size, label, className }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('shrink-0', className)}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {children}
    </svg>
  );
}
