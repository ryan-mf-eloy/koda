import { labelHue } from '../lib/meta';

export interface LabelDotProps {
  label: string;
}

/** The colored dot a label uses everywhere (same hue as its tag). */
export function LabelDot({ label }: LabelDotProps) {
  return (
    <span
      aria-hidden
      className="size-2 shrink-0 rounded-full"
      style={{ background: `oklch(0.72 0.14 ${labelHue(label)})` }}
    />
  );
}
