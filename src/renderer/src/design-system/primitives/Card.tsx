import type { HTMLAttributes, Ref } from 'react';
import { cn } from '@/shared/lib/cn';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Hover feedback for clickable cards. */
  interactive?: boolean;
  ref?: Ref<HTMLDivElement>;
}

/** Bordered surface for grouped content. No shadow. */
export function Card({ interactive = false, className, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'flex flex-col rounded-lg border border-line bg-surface',
        interactive &&
          'transition-[background-color,border-color] duration-(--duration-fast) ease-out hover:border-line-strong hover:bg-raised light:hover:bg-canvas',
        className,
      )}
      {...props}
    />
  );
}

/** Title row; put actions on the right as a second child. */
export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('flex items-start justify-between gap-3 px-4 pt-4 [&+*]:pt-3', className)}
      {...props}
    />
  );
}

export function CardTitle({ className, children, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3 className={cn('text-sm font-medium text-fg', className)} {...props}>
      {children}
    </h3>
  );
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-xs text-fg-muted', className)} {...props} />;
}

export function CardBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex-1 p-4', className)} {...props} />;
}

export function CardFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex items-center justify-end gap-2 border-t border-line px-4 py-3',
        className,
      )}
      {...props}
    />
  );
}
