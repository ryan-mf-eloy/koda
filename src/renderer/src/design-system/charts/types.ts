/** One named series of values, aligned with the chart's labels. */
export interface ChartSeries {
  name: string;
  values: number[];
  /** Any CSS color, e.g. a provider's brand colour; defaults to the categorical palette. */
  color?: string;
}

/** Props shared by the cartesian charts (line, area, bar). */
export interface CartesianChartProps {
  series: ChartSeries[];
  /** X-axis labels, one per value index. */
  labels: string[];
  /** Total height in px including axes. Width follows the container. */
  height?: number;
  formatValue?: (value: number) => string;
  /** Approximate number of horizontal grid lines. */
  yTicks?: number;
  /** Draw the first series in the neutral foreground color. */
  monochrome?: boolean;
  /** Stacked charts: adds a total row with this name to the tooltip (pass a translated word). */
  totalLabel?: string;
  /** Accessible summary of what the chart shows. */
  label?: string;
  className?: string;
}
