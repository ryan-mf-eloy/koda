import {
  AreaChart,
  BarChart,
  ChartLegend,
  DonutChart,
  Heatmap,
  LineChart,
  Sparkline,
} from '@/design-system/charts';
import { formatCost, formatTokens } from '@/shared/lib/format';
import { Specimen } from '../components/Specimen';
import type { GallerySection } from '../section';

const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const weeks = Array.from({ length: 14 }, (_, i) => `W${i + 1}`);

const tokens = [
  { name: 'Input', values: [182_000, 240_000, 210_000, 330_000, 410_000, 120_000, 90_000] },
  { name: 'Output', values: [64_000, 92_000, 71_000, 118_000, 160_000, 38_000, 22_000] },
  { name: 'Cached', values: [120_000, 150_000, 180_000, 200_000, 260_000, 80_000, 60_000] },
];
const spend = [
  { name: 'Spend', values: [2.1, 2.8, 2.4, 3.9, 4.6, 1.2, 0.8, 2.5, 3.1, 3.6, 4.2, 5.1, 4.4, 3.8] },
  { name: 'Budget', values: [3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4] },
];
const tasks = [
  { name: 'Done', values: [12, 18, 15, 22, 19, 6, 3] },
  { name: 'Failed', values: [1, 2, 0, 3, 1, 0, 0] },
  { name: 'Needs you', values: [3, 4, 2, 5, 6, 1, 1] },
];
const agents = [
  { label: 'Nova', value: 42 },
  { label: 'Rune', value: 28 },
  { label: 'Echo', value: 16 },
  { label: 'Juno', value: 9 },
  { label: 'Other', value: 5 },
];
const activity = days.map((_, r) =>
  Array.from({ length: 24 }, (_, h) => {
    const work = h >= 9 && h <= 18 ? 0.6 : h >= 7 && h <= 22 ? 0.25 : 0.04;
    const weekend = r >= 5 ? 0.35 : 1;
    return Math.min(1, Math.max(0, work * weekend + Math.sin(r * 7 + h * 1.3) * 0.25));
  }),
);

function Charts() {
  return (
    <div className="flex flex-col gap-6">
      <Specimen
        title="LineChart"
        description="Smooth monotone lines, hover crosshair + tooltip."
        column
      >
        <ChartLegend items={tokens} />
        <LineChart
          series={tokens}
          labels={days}
          formatValue={formatTokens}
          label="Tokens per day"
        />
      </Specimen>
      <Specimen
        title="AreaChart"
        description="Monochrome: the first series uses the foreground color."
        column
      >
        <ChartLegend items={spend} monochrome />
        <AreaChart
          series={spend}
          labels={weeks}
          monochrome
          formatValue={(n) => formatCost(n)}
          height={180}
        />
      </Specimen>
      <div className="grid grid-cols-2 gap-6">
        <Specimen title="BarChart" description="Grouped." column>
          <BarChart series={tasks} labels={days} height={180} />
        </Specimen>
        <Specimen title="BarChart stacked" column>
          <BarChart series={tasks} labels={days} stacked height={180} />
        </Specimen>
      </div>
      <Specimen title="DonutChart" description="Rounded gaps; hover a segment.">
        <DonutChart
          segments={agents}
          center={
            <>
              <span className="text-xl font-semibold tabular">100</span>
              <span className="text-xs text-fg-muted">tasks</span>
            </>
          }
          label="Tasks by agent"
        />
        <DonutChart segments={agents.slice(0, 2)} size={96} thickness={10} />
        <DonutChart segments={[{ label: 'Used', value: 1 }]} size={64} thickness={8} />
        <ChartLegend
          items={agents.map((a) => ({ name: a.label, value: String(a.value) }))}
          className="max-w-48 flex-col items-start"
        />
      </Specimen>
      <Specimen title="Sparkline">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-fg-muted">Tokens</span>
          <Sparkline values={tokens[0]!.values} />
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-fg-muted">Spend</span>
          <Sparkline
            values={spend[0]!.values}
            area
            color="var(--success)"
            width={120}
            height={28}
          />
        </div>
        <Sparkline values={[3, 3, 3, 3]} color="var(--fg-muted)" />
      </Specimen>
      <Specimen title="Heatmap" description="Agent activity by weekday and hour.">
        <Heatmap
          rows={activity}
          rowLabels={days}
          columnLabels={Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'))}
          cellSize={14}
        />
        <Heatmap
          rows={[activity[0]!.slice(0, 12), activity[2]!.slice(4, 16)]}
          cellSize={10}
          hue={245}
        />
      </Specimen>
    </div>
  );
}

export const section: GallerySection = {
  id: 'charts',
  title: 'Charts',
  order: 60,
  Component: Charts,
};
