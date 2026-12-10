export interface MonogramProps {
  text: string;
}

/** Fallback glyph: the first letter of a name in a rounded square (inside a 16px Glyph). */
export function Monogram({ text }: MonogramProps) {
  const letter = (text.trim()[0] ?? '?').toUpperCase();
  return (
    <>
      <rect x="1.75" y="1.75" width="12.5" height="12.5" rx="3.5" />
      <text
        x="8"
        y="8"
        dy="0.36em"
        textAnchor="middle"
        fontSize="8"
        fontWeight="600"
        fontFamily="var(--font-sans)"
        fill="currentColor"
        stroke="none"
      >
        {letter}
      </text>
    </>
  );
}
