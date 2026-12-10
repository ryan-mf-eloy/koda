export interface QuietStatProps {
  label: string;
  value: number;
}

/** A secondary number with its label on the same line. Lives inside a `<dl>`. */
export function QuietStat({ label, value }: QuietStatProps) {
  return (
    <div className="flex min-w-0 flex-row-reverse items-baseline justify-end gap-1.5">
      <dt className="truncate text-xs text-fg-muted">{label}</dt>
      <dd className="text-base font-medium text-fg tabular">{value}</dd>
    </div>
  );
}
