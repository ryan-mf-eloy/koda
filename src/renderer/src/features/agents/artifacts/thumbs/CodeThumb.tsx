const lines: { indent: number; parts: [string, number][] }[] = [
  {
    indent: 0,
    parts: [
      ['bg-ai', 18],
      ['bg-fg-muted', 30],
      ['bg-success', 34],
    ],
  },
  {
    indent: 0,
    parts: [
      ['bg-ai', 18],
      ['bg-fg-muted', 22],
      ['bg-success', 40],
    ],
  },
  { indent: 0, parts: [] },
  { indent: 0, parts: [['bg-fg-faint', 70]] },
  {
    indent: 0,
    parts: [
      ['bg-ai', 14],
      ['bg-info', 22],
      ['bg-fg-muted', 26],
    ],
  },
  {
    indent: 1,
    parts: [
      ['bg-fg-muted', 18],
      ['bg-success', 30],
    ],
  },
  {
    indent: 1,
    parts: [
      ['bg-fg-muted', 26],
      ['bg-info', 16],
    ],
  },
  { indent: 0, parts: [['bg-fg-muted', 10]] },
];

/** Code: indented lines of coloured tokens on the editor background. */
export function CodeThumb() {
  return (
    <div className="flex h-full w-full flex-col justify-center gap-[5%] bg-canvas p-[10%]">
      {lines.map((line, i) => (
        <div
          key={i}
          className="flex h-[5%] items-center gap-[3%]"
          style={{ paddingLeft: `${line.indent * 10}%` }}
        >
          {line.parts.map(([color, width], j) => (
            <span
              key={j}
              className={`h-full rounded-full ${color}`}
              style={{ width: `${width}%` }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
