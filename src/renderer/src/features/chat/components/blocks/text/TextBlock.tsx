import type { BlockOf } from '../types';
import { Markdown } from './Markdown';

export interface TextBlockProps {
  block: BlockOf<'text'>;
}

/** Open markdown text, 14/22. */
export function TextBlock({ block }: TextBlockProps) {
  return <Markdown>{block.markdown}</Markdown>;
}
