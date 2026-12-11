import type * as z from 'zod';
import type { Principal } from '@koda/contracts/principal';
import type { KodaOutputs } from '@koda/contracts/rpc';
import type { ListInputSchema } from '@koda/contracts/rpc/agents';
import { notImplemented, type Implementer, type MaybePromise } from './shared';

/**
 * Package P4 (L10): `agents.*`, `onboarding.starterTeam`, `onboarding.createTeam`. `undefined`
 * until `core/agents` lands. `list` is also the `system.boot.sidebar.agents` part (L01 §3.3).
 */
export interface AgentsFacade {
  /** `agents.list` with parsed input; the boot aggregator asks for the first page. */
  list(input: AgentListInput, principal: Principal): MaybePromise<KodaOutputs['agents']['list']>;
}

/** `agents.list` input after parsing (defaults applied). */
export type AgentListInput = z.output<typeof ListInputSchema>;

export function agentsRoutes(os: Implementer, agents: AgentsFacade | undefined) {
  void agents; // unused until the stubs below are replaced
  return {
    agents: {
      list: os.agents.list.handler(notImplemented('agents.list')),
      get: os.agents.get.handler(notImplemented('agents.get')),
      activity: os.agents.activity.handler(notImplemented('agents.activity')),
      instructionVersions: os.agents.instructionVersions.handler(
        notImplemented('agents.instructionVersions'),
      ),
      templates: os.agents.templates.handler(notImplemented('agents.templates')),
      validate: os.agents.validate.handler(notImplemented('agents.validate')),
      draft: os.agents.draft.handler(notImplemented('agents.draft')),
      saveDraft: os.agents.saveDraft.handler(notImplemented('agents.saveDraft')),
      discardDraft: os.agents.discardDraft.handler(notImplemented('agents.discardDraft')),
      create: os.agents.create.handler(notImplemented('agents.create')),
      update: os.agents.update.handler(notImplemented('agents.update')),
      restoreInstructions: os.agents.restoreInstructions.handler(
        notImplemented('agents.restoreInstructions'),
      ),
      duplicate: os.agents.duplicate.handler(notImplemented('agents.duplicate')),
      pause: os.agents.pause.handler(notImplemented('agents.pause')),
      resume: os.agents.resume.handler(notImplemented('agents.resume')),
      archive: os.agents.archive.handler(notImplemented('agents.archive')),
      unarchive: os.agents.unarchive.handler(notImplemented('agents.unarchive')),
      delete: os.agents.delete.handler(notImplemented('agents.delete')),
      reorder: os.agents.reorder.handler(notImplemented('agents.reorder')),
      saveTemplate: os.agents.saveTemplate.handler(notImplemented('agents.saveTemplate')),
      renameTemplate: os.agents.renameTemplate.handler(notImplemented('agents.renameTemplate')),
      deleteTemplate: os.agents.deleteTemplate.handler(notImplemented('agents.deleteTemplate')),
      restoreTemplate: os.agents.restoreTemplate.handler(notImplemented('agents.restoreTemplate')),
    },
    onboarding: {
      starterTeam: os.onboarding.starterTeam.handler(notImplemented('onboarding.starterTeam')),
      createTeam: os.onboarding.createTeam.handler(notImplemented('onboarding.createTeam')),
    },
  };
}
