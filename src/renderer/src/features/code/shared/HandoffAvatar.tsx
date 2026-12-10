import { AgentAvatar, type AvatarAgent } from '@/design-system/mascots';

export interface HandoffAvatarProps {
  /** The agent the work is handed to; a blank slot of the same size while it loads. */
  agent?: AvatarAgent;
  size?: number;
}

/**
 * Leading glyph of a "hand this to an agent" button: the agent's own small, still mascot, so the
 * button reads as a person to talk to rather than an AI action.
 */
export function HandoffAvatar({ agent, size = 16 }: HandoffAvatarProps) {
  if (!agent)
    return <span aria-hidden className="shrink-0" style={{ width: size, height: size }} />;
  return <AgentAvatar agent={agent} size={size} label={null} showStatus={false} animated={false} />;
}
