import { Ellipsis, GitBranchPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Agent, Task, WorkflowTrigger } from '@/domain';
import { Button, IconButton, Menu, MenuItem, MenuLabel, toast } from '@/design-system/primitives';
import { branchName, simulateDevelopment, simulatedTriggers } from '../lib/development';
import { useStateName } from '../lib/use-state-name';
import { useTasksStore } from '../store/tasks-store';
import { AutomationHint } from './AutomationHint';
import { DevBranchRow } from './DevBranchRow';
import { DevPullRow } from './DevPullRow';
import { DevRunRow } from './DevRunRow';
import { DrawerSection } from './DrawerSection';

export interface DevelopmentSectionProps {
  task: Task;
  agentMap: Map<string, Agent>;
}

/**
 * Where the implementation stands: branch, pull request and the agent's run, then what the
 * workflow will do next. The `⋯` menu simulates Git events so the rules can be seen working.
 */
export function DevelopmentSection({ task, agentMap }: DevelopmentSectionProps) {
  const { t } = useTranslation('tasks');
  const nameOf = useStateName();
  const update = useTasksStore((state) => state.update);
  const applyTrigger = useTasksStore((state) => state.applyTrigger);
  const dev = task.development;
  const empty = !dev?.branch && !dev?.pull && !dev?.run;

  /** Updates the mock development data, runs the rule and says what happened. */
  const fire = (trigger: WorkflowTrigger, title?: string) => {
    update(task.id, { development: simulateDevelopment(task, trigger) });
    const applied = applyTrigger(task.id, trigger);
    const event = t(`via.${trigger}`);
    if (applied) {
      toast({
        title: t('automation.moved', { state: nameOf(applied.state), event }),
        description: title,
        action: { label: t('automation.undo'), onClick: applied.undo },
      });
    } else {
      toast({ title: title ?? t('automation.stayed', { event }) });
    }
  };

  const createBranch = () => {
    const name = branchName(task, task.assigneeAgentId);
    void navigator.clipboard?.writeText(name);
    fire('branch-created', t('dev.branchCopied', { name }));
  };

  const copyBranch = (name: string) => {
    void navigator.clipboard?.writeText(name);
    toast({ title: t('dev.branchCopied', { name }), tone: 'success' });
  };

  return (
    <DrawerSection
      title={t('dev.title')}
      actions={
        <Menu
          align="end"
          trigger={
            <IconButton label={t('dev.menu')} size="xs">
              <Ellipsis strokeWidth={1.75} />
            </IconButton>
          }
        >
          <MenuLabel>{t('dev.simulate')}</MenuLabel>
          {simulatedTriggers.map((trigger) => (
            <MenuItem key={trigger} onSelect={() => fire(trigger)}>
              <span className="inline-block first-letter:uppercase">{t(`via.${trigger}`)}</span>
            </MenuItem>
          ))}
        </Menu>
      }
    >
      {empty ? (
        <div className="flex min-h-8 items-center gap-2.5 text-sm text-fg-muted">
          <span className="min-w-0 flex-1 truncate">{t('dev.empty')}</span>
          <Button
            size="xs"
            variant="ghost"
            icon={<GitBranchPlus strokeWidth={1.75} />}
            onClick={createBranch}
          >
            {t('dev.createBranch')}
          </Button>
        </div>
      ) : (
        <div className="-mx-2 flex flex-col">
          {dev?.pull ? <DevPullRow pull={dev.pull} /> : null}
          {dev?.branch ? (
            <DevBranchRow branch={dev.branch} onCopy={() => copyBranch(dev.branch!.name)} />
          ) : null}
          {dev?.run ? <DevRunRow run={dev.run} agent={agentMap.get(dev.run.agentId)} /> : null}
        </div>
      )}
      <AutomationHint task={task} />
    </DrawerSection>
  );
}
