import { AgentAvatar, type AvatarAgent } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';

export interface AgentMentionTokenProps {
  agent: AvatarAgent;
  className?: string;
}

/**
 * A mentioned agent inline with text: its tiny static mascot (18px, centred on the line) and its
 * name in the info (link) colour. Read-only; wrap it in a link or button to make it open the agent.
 */
export function AgentMentionToken({ agent, className }: AgentMentionTokenProps) {
  return (
    <span
      className={cn(
        'inline-flex items-baseline gap-1 align-baseline font-medium text-info',
        className,
      )}
    >
      <AgentAvatar
        agent={agent}
        size={18}
        mood="idle"
        animated={false}
        showStatus={false}
        label={null}
        className="self-center"
      />
      <span>{agent.name}</span>
    </span>
  );
}
