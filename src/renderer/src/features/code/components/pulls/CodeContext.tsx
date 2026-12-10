import type { DiffFile, DiffLine } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { useSyntaxTokens } from '../../hooks/use-syntax-tokens';
import { DiffCode } from '../diff/DiffCode';

export interface CodeContextProps {
  file: DiffFile;
  line: number;
  cacheKey: string;
}

/** Finds up to three diff lines ending at `line` (new side). */
export function contextLines(
  file: DiffFile,
  line: number,
): { hunk: number; index: number; line: DiffLine }[] {
  for (const [h, hunk] of file.hunks.entries()) {
    const at = hunk.lines.findIndex((l) => l.kind !== 'del' && l.newNumber === line);
    if (at === -1) continue;
    return hunk.lines
      .slice(Math.max(0, at - 2), at + 1)
      .map((l, k) => ({ hunk: h, index: Math.max(0, at - 2) + k, line: l }));
  }
  return [];
}

/** The three lines of code a review comment points at. */
export function CodeContext({ file, line, cacheKey }: CodeContextProps) {
  const tokens = useSyntaxTokens(cacheKey, file);
  const rows = contextLines(file, line);
  if (rows.length === 0) return null;
  return (
    <div className="overflow-x-auto border-b border-line bg-canvas">
      {rows.map(({ hunk, index, line: row }) => (
        <div
          key={`${hunk}:${index}`}
          className={cn(
            'flex',
            row.kind === 'add' && 'bg-diff-add',
            row.kind === 'del' && 'bg-diff-del',
          )}
        >
          <span className="w-10 shrink-0 pr-2 text-right font-mono text-xs leading-5 text-fg-faint tabular select-none">
            {row.newNumber ?? row.oldNumber}
          </span>
          <span
            aria-hidden
            className={cn(
              'w-4 shrink-0 font-mono text-xs leading-5',
              row.kind === 'add' ? 'text-success' : row.kind === 'del' ? 'text-danger' : '',
            )}
          >
            {row.kind === 'add' ? '+' : row.kind === 'del' ? '−' : ''}
          </span>
          <DiffCode line={row} tokens={tokens?.[hunk]?.[index]} wrap={false} />
        </div>
      ))}
    </div>
  );
}
