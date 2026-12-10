import { Markdown } from '../../common/Markdown';

export interface MarkdownThumbProps {
  markdown: string;
}

/** A markdown file, rendered, on a plain sheet in the app's own theme. */
export function MarkdownThumb({ markdown }: MarkdownThumbProps) {
  return (
    <div
      className="absolute overflow-hidden rounded-md bg-surface px-11 py-9 shadow-md"
      style={{ left: 96, top: 52, width: 448, height: 560 }}
    >
      <Markdown className="text-base [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:text-lg">
        {markdown}
      </Markdown>
    </div>
  );
}
