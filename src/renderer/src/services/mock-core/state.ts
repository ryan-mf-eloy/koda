import type { Agent } from '@koda/contracts/entities/agent';
import type { Conversation } from '@koda/contracts/entities/conversation';
import type { User } from '@koda/contracts/entities/profile';
import { fail, type MockKernel } from './kernel';
import type { MockSeed } from './seed';
import { MOCK_SETTING_DEFAULTS } from './settings-defaults';

/** Everything one mock Core stores, in memory (lost on reload, like the legacy mock). */
export class MockState {
  /** Sidebar order is the array order (`agents.reorder`). */
  agents: Agent[];
  readonly conversations = new Map<string, Conversation>();
  profile: User;
  readonly settings = new Map<string, unknown>();
  onboarding: { completedAt: string | null; skipped: boolean };
  legacyImportedAt: string | null = null;
  /** L03 vault state (`?vault=` picks a first-run branch, L26 §4.1); a set-up vault is unlocked. */
  vault: { state: 'uninitialized' | 'unavailable' | 'unlocked'; method: string | null } = {
    state: 'unlocked',
    method: 'safe-storage',
  };
  readonly legacyReview = new Map<string, unknown>();
  /** `onboarding.createTeam` runs: idempotency key → starter id → agent id (L10 §5.10). */
  readonly onboardingRuns = new Map<string, Map<string, string>>();

  constructor(
    readonly kernel: MockKernel,
    seed: MockSeed,
  ) {
    this.agents = seed.agents;
    for (const conversation of seed.conversations)
      this.conversations.set(conversation.id, conversation);
    this.profile = seed.profile;
    // A seeded workspace has been through onboarding; an empty one is a first run.
    this.onboarding = {
      completedAt: seed.agents.length > 0 ? new Date(kernel.startedAt).toISOString() : null,
      skipped: false,
    };
  }

  agent(id: string): Agent {
    const agent = this.agents.find((candidate) => candidate.id === id);
    if (!agent) fail('agent.not_found', id);
    return agent;
  }

  /** Writes a new revision of the agent and records `(agents, id)`; returns the changeSeq. */
  putAgent(next: Agent): number {
    const index = this.agents.findIndex((candidate) => candidate.id === next.id);
    const stamped = { ...next, rev: next.rev + (index >= 0 ? 1 : 0), updatedAt: this.kernel.iso() };
    if (index >= 0) this.agents[index] = stamped;
    else this.agents.push(stamped);
    return this.kernel.change('agents', next.id);
  }

  conversation(id: string): Conversation {
    const conversation = this.conversations.get(id);
    if (!conversation) fail('conversation.not_found', id);
    return conversation;
  }

  putConversation(next: Conversation, isNew = false): number {
    this.conversations.set(next.id, {
      ...next,
      rev: isNew ? next.rev : next.rev + 1,
      updatedAt: this.kernel.iso(),
    });
    return this.kernel.change('conversations', next.id);
  }

  setting(key: string): unknown {
    if (this.settings.has(key)) return this.settings.get(key);
    return MOCK_SETTING_DEFAULTS[key]?.default;
  }
}
