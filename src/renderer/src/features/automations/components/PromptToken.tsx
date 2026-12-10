import type { Agent } from '@/domain';
import { AgentAvatar, AgentMention } from '@/design-system/mascots';
import { conceptIcons, ICON_STROKE } from '@/design-system/icons';
import { cn } from '@/shared/lib/cn';
import { SKILL_PREFIX, type PromptSegment } from '../lib/prompt-tokens';

export interface PromptTokenProps {
  segment: Exclude<PromptSegment, { kind: 'text' }>;
  /** The mentioned agent, for its avatar (agent tokens only). */
  agent?: Agent;
  /**
   * `text`: read-only views — `AgentMention` for agents, the skill icon then the slug for skills.
   * `field`: drawn behind the textarea, so it must keep the exact width of the typed text: the
   * avatar or icon covers the `@` and nothing changes weight or spacing.
   */
  variant: 'text' | 'field';
}

const SkillIcon = conceptIcons.skill;

const variableClass = 'rounded-xs bg-selected text-fg ring-2 ring-selected box-decoration-clone';
const inline = 'inline-flex items-baseline gap-1 align-baseline font-medium';
const cover = 'absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2';

/** An agent mention, a skill or a variable inside the instructions. */
export function PromptToken({ segment, agent, variant }: PromptTokenProps) {
  if (segment.kind === 'variable') return <span className={variableClass}>{segment.text}</span>;
  if (variant === 'text' && segment.kind === 'agent' && agent)
    return <AgentMention agent={agent} />;

  const mark =
    segment.kind === 'agent' && agent ? (
      <AgentAvatar
        agent={agent}
        size={variant === 'field' ? 16 : 18}
        showStatus={false}
        animated={false}
        label={null}
        className={variant === 'field' ? cover : 'self-center'}
      />
    ) : (
      <SkillIcon
        strokeWidth={ICON_STROKE}
        aria-hidden
        className={cn('size-3.5 shrink-0', variant === 'field' ? cover : 'self-center')}
      />
    );
  const tone = segment.kind === 'agent' ? 'text-info' : 'text-ai';
  const body = segment.text.slice(1);

  if (variant === 'text') {
    return (
      <span className={cn(inline, tone)}>
        {mark}
        {segment.kind === 'agent' ? body : body.slice(SKILL_PREFIX.length)}
      </span>
    );
  }
  return (
    <span className={tone}>
      <span className="relative">
        <span className="text-transparent">@</span>
        {mark}
      </span>
      {segment.kind === 'skill' ? (
        <>
          <span className="opacity-60">{body.slice(0, SKILL_PREFIX.length)}</span>
          {body.slice(SKILL_PREFIX.length)}
        </>
      ) : (
        body
      )}
    </span>
  );
}
