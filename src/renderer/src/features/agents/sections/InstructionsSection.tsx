import { ChevronDown, History, Lightbulb } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Collapsible,
  Menu,
  MenuItem,
  MenuLabel,
  Timestamp,
} from '@/design-system/primitives';
import { useDraft } from '../store/draft-context';
import { InstructionsEditor } from '../common/InstructionsEditor';
import { SectionFrame } from './SectionFrame';
import { instructionVersions } from './instruction-versions';

const tips = ['role', 'examples', 'boundaries', 'output'] as const;

export function InstructionsSection() {
  const { t } = useTranslation('agents');
  const instructions = useDraft((state) => state.draft.instructions);
  const original = useDraft((state) => state.original);
  const set = useDraft((state) => state.set);
  const versions = instructionVersions(original.instructions, original.createdAt);

  const history = (
    <Menu
      align="end"
      trigger={
        <Button size="sm" variant="ghost" icon={<History strokeWidth={1.75} />}>
          {t('instructions.history')}
        </Button>
      }
    >
      <MenuLabel>{t('instructions.versions')}</MenuLabel>
      {versions.map((version) => (
        <MenuItem key={version.id} onSelect={() => set('instructions', version.text)}>
          <span className="flex min-w-56 items-center gap-3">
            <span className="flex flex-1 flex-col">
              <span>{t(`instructions.version.${version.id}`)}</span>
              <span className="text-xs text-fg-muted">
                {t('instructions.tokensShort', { count: Math.round(version.text.length / 4) })}
              </span>
            </span>
            <Timestamp date={version.at} className="text-xs" />
          </span>
        </MenuItem>
      ))}
    </Menu>
  );

  return (
    <SectionFrame section="instructions">
      <InstructionsEditor
        value={instructions}
        onChange={(value) => set('instructions', value)}
        toolbarExtra={history}
        minHeightClassName="h-[420px]"
      />
      <Collapsible
        className="rounded-lg bg-inset"
        trigger={(open) => (
          <button
            type="button"
            className="flex h-10 w-full items-center gap-2 rounded-lg px-3 text-sm text-fg-secondary outline-none hover:text-fg focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Lightbulb strokeWidth={1.75} className="size-4 text-warning" />
            <span className="flex-1 text-left">{t('instructions.tips')}</span>
            <ChevronDown
              strokeWidth={1.75}
              className={`size-4 text-fg-muted transition-transform duration-(--duration-base) ${open ? 'rotate-180' : ''}`}
            />
          </button>
        )}
      >
        <ul className="flex flex-col gap-2 px-3 pb-3 pl-9 text-sm text-fg-secondary">
          {tips.map((tip) => (
            <li key={tip} className="list-disc">
              <span className="font-medium text-fg">{t(`instructions.tip.${tip}.title`)}</span>{' '}
              {t(`instructions.tip.${tip}.body`)}
            </li>
          ))}
        </ul>
      </Collapsible>
    </SectionFrame>
  );
}
