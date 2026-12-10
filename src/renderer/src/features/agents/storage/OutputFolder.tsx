import { FolderOpen, FolderPlus, RotateCcw, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AgentStorage, AllowedDirectory } from '@/domain';
import {
  Button,
  IconButton,
  Input,
  Menu,
  MenuItem,
  MenuLabel,
  SegmentedControl,
  Switch,
  toast,
} from '@/design-system/primitives';
import { defaultOutputDir } from '../lib/storage';
import { SettingRow } from '../sections/SettingRow';

export interface OutputFolderProps {
  storage: AgentStorage;
  agentName: string;
  onChange: (next: AgentStorage) => void;
}

/** Simulated folder picker choices (mock phase: no real file dialog). */
const candidates = [
  '~/Documents/Koda',
  '~/code/acme-web',
  '~/Desktop/Exports',
  '~/Documents/specs',
];

/** Where the agent writes outputs, whether it may write elsewhere, and extra allowed folders. */
export function OutputFolder({ storage, agentName, onChange }: OutputFolderProps) {
  const { t } = useTranslation('agents');
  const fallback = defaultOutputDir(agentName);
  const patch = (next: Partial<AgentStorage>) => onChange({ ...storage, ...next });
  const setExtra = (dirs: AllowedDirectory[]) => patch({ extraDirs: dirs });
  const free = candidates.filter(
    (path) => path !== storage.outputDir && !storage.extraDirs.some((dir) => dir.path === path),
  );

  const picker = (
    label: string,
    onPick: (path: string) => void,
    icon = <FolderOpen strokeWidth={1.75} />,
  ) => (
    <Menu
      align="end"
      trigger={
        <Button size="md" variant="secondary" icon={icon}>
          {label}
        </Button>
      }
    >
      <MenuLabel>{t('storage.recentFolders')}</MenuLabel>
      {free.map((path) => (
        <MenuItem key={path} onSelect={() => onPick(path)}>
          <span className="font-mono text-xs">{path}</span>
        </MenuItem>
      ))}
    </Menu>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <label htmlFor="agent-output-dir" className="text-sm font-medium">
          {t('storage.outputDir')}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id="agent-output-dir"
            value={storage.outputDir}
            onChange={(event) => patch({ outputDir: event.target.value })}
            className="font-mono text-xs"
            containerClassName="min-w-60 flex-1"
          />
          {picker(t('storage.choose'), (outputDir) => patch({ outputDir }))}
          <IconButton
            label={t('storage.reveal')}
            variant="ghost"
            onClick={() =>
              toast({ title: t('artifacts.revealed'), description: storage.outputDir })
            }
          >
            <FolderOpen strokeWidth={1.75} />
          </IconButton>
        </div>
        {storage.outputDir !== fallback ? (
          <Button
            size="xs"
            variant="ghost"
            icon={<RotateCcw strokeWidth={1.75} />}
            onClick={() => patch({ outputDir: fallback })}
            className="self-start"
          >
            {t('storage.resetDir', { path: fallback })}
          </Button>
        ) : null}
      </div>

      <div className="divide-y divide-line rounded-lg border border-line bg-surface">
        <SettingRow
          title={t('storage.restrict')}
          description={t('storage.restrictHint')}
          control={
            <Switch
              checked={storage.restrictToOutputDir}
              onCheckedChange={(restrictToOutputDir) => patch({ restrictToOutputDir })}
              aria-label={t('storage.restrict')}
            />
          }
        />
        {storage.extraDirs.map((dir) => (
          <div key={dir.path} className="flex min-h-13 items-center gap-3 px-4 py-2">
            <span className="min-w-0 flex-1 truncate font-mono text-xs" title={dir.path}>
              {dir.path}
            </span>
            <SegmentedControl<AllowedDirectory['access']>
              size="sm"
              aria-label={t('storage.accessFor', { path: dir.path })}
              value={dir.access}
              onValueChange={(access) =>
                setExtra(
                  storage.extraDirs.map((other) =>
                    other.path === dir.path ? { ...other, access } : other,
                  ),
                )
              }
              options={[
                { value: 'read', label: t('storage.access.read') },
                { value: 'write', label: t('storage.access.write') },
              ]}
            />
            <IconButton
              size="sm"
              label={t('storage.removeDir', { path: dir.path })}
              onClick={() => setExtra(storage.extraDirs.filter((other) => other.path !== dir.path))}
            >
              <X strokeWidth={1.75} />
            </IconButton>
          </div>
        ))}
        <div className="flex min-h-13 items-center gap-3 px-4 py-2">
          <span className="flex-1 text-xs text-fg-muted">
            {storage.extraDirs.length === 0 ? t('storage.noExtraDirs') : t('storage.extraDirsHint')}
          </span>
          {free.length > 0
            ? picker(
                t('storage.addDir'),
                (path) => setExtra([...storage.extraDirs, { path, access: 'read' }]),
                <FolderPlus strokeWidth={1.75} />,
              )
            : null}
        </div>
      </div>
    </div>
  );
}
