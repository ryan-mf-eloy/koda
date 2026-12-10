export interface SubHeadingProps {
  children: string;
  count?: number;
}

/** A small label over a group of rows inside a section. */
export function SubHeading({ children, count }: SubHeadingProps) {
  return (
    <h3 className="flex h-6 items-center gap-1.5 text-xs font-medium text-fg-muted">
      {children}
      {count ? <span className="font-normal tabular">{count}</span> : null}
    </h3>
  );
}
