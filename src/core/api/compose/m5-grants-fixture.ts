import { onTestFinished, vi } from 'vitest';
import { tableForm } from '../../../../test/fixtures/agent-validation-table';
import { createIntegrationCatalogue, createIntegrationPolicy } from '../../integrations';
import * as agents from './agents';
import * as covered from './covered';
import * as libraries from './libraries';
import { requiredIntegrations } from './m5-grants';
import { desktopFixture } from './m4-fixture';

export const device = 'device:dev_01JF0000000000000000000000';
export const github = { integrationId: 'github', access: 'read', requiresApproval: true } as const;
export const account = 'acc_01JF0000000000000000000001';

export async function grantDesktop(start: Parameters<typeof desktopFixture>[0]) {
  const desktop = desktopFixture(start, device, ['read', 'manage', 'chat']);
  const { buildLibraries } = libraries;
  const { buildAgents } = agents;
  const anchor = vi.spyOn(covered, 'createCoveredSigning');
  let library: ReturnType<typeof buildLibraries>['skills'];
  let policy: ReturnType<typeof createIntegrationPolicy>;
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  vi.spyOn(libraries, 'buildLibraries').mockImplementation((k, d) => {
    const result = anchor.mock.results.at(-1);
    if (result?.type !== 'return') throw new Error('Missing covered signing service');
    const signing = result.value;
    const catalogue = createIntegrationCatalogue();
    policy = createIntegrationPolicy({
      ...k,
      catalogue,
      view: vi.fn(),
      signing,
      bus: k.domainBus,
      secrets: d.secrets.store,
      untrusted: (text) => text,
      probeApi: vi.fn(),
    });
    const composed = buildLibraries(k, { required: requiredIntegrations(policy), ...d });
    library = composed.skills;
    return composed;
  });
  vi.spyOn(agents, 'buildAgents').mockImplementation((k, d) =>
    buildAgents(k, { grants: policy.agentGrants, ...d }),
  );
  const t = await desktop();
  t.db
    .prepare(
      `INSERT INTO integration_accounts
    (id,integration_id,external_id,name,handle,is_default,connected_at,auth_method)
    VALUES(?,'github','first','First','first',1,0,'token')`,
    )
    .run(account);
  const form = tableForm(t.model.providerId, { modelId: t.model.modelId, tools: [github] });
  const { value: agent } = await t.client.agents.create({ form });
  return {
    t,
    agent,
    get library() {
      return library;
    },
    get policy() {
      return policy;
    },
  };
}
