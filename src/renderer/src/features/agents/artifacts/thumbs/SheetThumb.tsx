import { cn } from '@/shared/lib/cn';

const fill = [
  [0.7, 0.4, 0.5, 0.4, 0.3],
  [0.9, 0.3, 0.6, 0.5, 0.4],
  [0.6, 0.5, 0.3, 0.6, 0.5],
  [0.8, 0.4, 0.5, 0.3, 0.6],
  [0.5, 0.6, 0.4, 0.5, 0.3],
  [0.7, 0.3, 0.6, 0.4, 0.5],
];

/** A spreadsheet corner: tinted header row, row numbers and a selected cell. */
export function SheetThumb() {
  return (
    <div className="grid h-full w-full grid-cols-[0.5fr_repeat(5,1fr)] grid-rows-7 bg-surface">
      <div className="border-r border-b border-line bg-inset" />
      {fill[0]!.map((_, col) => (
        <div key={col} className="border-r border-b border-line bg-success-soft" />
      ))}
      {fill.map((row, r) => (
        <div key={r} className="contents">
          <div className="border-r border-b border-line bg-inset" />
          {row.map((width, c) => (
            <div
              key={c}
              className={cn(
                'flex items-center border-r border-b border-line px-[12%]',
                r === 2 && c === 2 && 'outline-2 -outline-offset-2 outline-success',
                c > 0 && 'justify-end',
              )}
            >
              <span
                className={cn('h-[22%] rounded-full', c === 0 ? 'bg-fg-muted' : 'bg-fg-faint')}
                style={{ width: `${width * 100}%` }}
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
