import { chartSeries } from '@/design-system/tokens';

const bars = [
  [0.3, 0.2, 0.1],
  [0.35, 0.25, 0.12],
  [0.4, 0.3, 0.1],
  [0.32, 0.35, 0.15],
  [0.45, 0.3, 0.12],
  [0.15, 0.08, 0.04],
  [0.1, 0.05, 0.03],
];

/** A filled stacked bar chart on a baseline. */
export function ChartThumb() {
  return (
    <div className="flex h-full w-full items-end gap-[5%] px-[12%] pt-[14%] pb-[12%]">
      {bars.map((stack, i) => (
        <div
          key={i}
          className="flex h-full flex-1 flex-col-reverse gap-[2px] border-b border-line-strong"
        >
          {stack.map((value, j) => (
            <span
              key={j}
              className="w-full first:rounded-none last:rounded-t-[3px]"
              style={{ height: `${value * 100}%`, background: chartSeries[j] }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
