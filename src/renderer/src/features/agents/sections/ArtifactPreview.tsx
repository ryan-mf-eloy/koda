import { useTranslation } from 'react-i18next';
import type { Artifact } from '@/domain';
import { Markdown } from '../common/Markdown';

export interface ArtifactPreviewProps {
  artifact: Artifact;
}

/** A believable preview body per artifact kind (mock content). */
export function ArtifactPreview({ artifact }: ArtifactPreviewProps) {
  const { t } = useTranslation('agents');
  const frame = 'rounded-lg border border-line bg-inset p-4';

  if (artifact.kind === 'code') {
    return (
      <pre className={`${frame} overflow-x-auto font-mono text-xs leading-5 text-fg-secondary`}>
        {`import { z } from 'zod';\nimport plans from '../../config/pricing.json';\n\nconst Plan = z.object({\n  id: z.string(),\n  monthly: z.number().positive(),\n  currency: z.enum(['USD', 'EUR', 'BRL']),\n});\n\nexport const pricing = z.array(Plan).parse(plans);`}
      </pre>
    );
  }
  if (artifact.kind === 'sheet') {
    const rows = [
      ['Plan', 'Acme', 'Northwind', 'Globex'],
      ['Starter', '$12', '$15', '$10'],
      ['Team', '$29', '$32', '$25'],
      ['Business', '$59', '$64', '$49'],
    ];
    return (
      <div className={`${frame} overflow-x-auto p-0`}>
        <table className="w-full text-xs tabular">
          <tbody>
            {rows.map((row, i) => (
              <tr
                key={row[0]}
                className={
                  i === 0 ? 'font-medium text-fg' : 'border-t border-line text-fg-secondary'
                }
              >
                {row.map((cell) => (
                  <td key={cell} className="px-3 py-2">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (artifact.kind === 'image' || artifact.kind === 'slides' || artifact.kind === 'page') {
    return (
      <div
        className={`${frame} flex aspect-video flex-col items-center justify-center gap-2 text-center`}
      >
        <span className="text-sm font-medium">{artifact.title}</span>
        <span className="text-xs text-fg-muted">{t('artifacts.previewHint')}</span>
      </div>
    );
  }
  return (
    <div className={frame}>
      <Markdown>{`# ${artifact.title}\n\n${artifact.summary}\n\n## Summary\n- Owners confirmed for every workstream\n- Rollback plan reviewed by Juno\n- Open question: pricing config reload without deploy\n\n## Next steps\n1. Freeze merges Thursday 18:00\n2. Go/no-go Friday 09:30`}</Markdown>
    </div>
  );
}
