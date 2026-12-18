import { expect, it } from 'vitest';
import { mockTransport } from './transport';
import { refusal } from './m6-local';
import { ContractViolation } from './validating-client';

it('L05 AC 13 a settings write cannot grant disclosure or duplicate a system login', async () => {
  const backend = await mockTransport('empty');
  try {
    const { runtimes, settings, providers } = backend.client;
    await runtimes.detect({ kind: 'codex' });
    await settings.set({ key: 'runtimes.codex', value: true });
    expect(
      (await providers.subscriptionOptions({})).find((r) => r.runtime === 'codex'),
    ).toMatchObject({ disclosureAccepted: false, flagEnabled: false });
    await refusal(
      runtimes.addLogin({ runtime: 'codex', isolated: false }),
      'runtime.disclosure_required',
    );
    await refusal(runtimes.openInstaller({ kind: 'grok' }), 'runtime.no_installer');
  } finally {
    await backend.close();
  }
});
it('L05 AC 12 isolates ACP review forms and rejects reserved environment names before consumption', async () => {
  const backend = await mockTransport('empty');
  try {
    const { runtimes, secrets } = backend.client;
    const {
      value: { requestId: secretFormId },
    } = await secrets.createForm({
      purposeKey: 'providers.add_key',
      fields: [
        { name: 'key', label: 'Key', kind: 'secret', required: true, secretKind: 'api-key' },
      ],
      target: { kind: 'provider-credential' },
    });
    await secrets.submitRequested({ requestId: secretFormId, value: 'contract fixture only' });
    const input = { name: 'Example peer', command: '/mock/peer', args: ['--stdio'] };
    const args = { ...input, env: [{ key: 'EXAMPLE_INPUT', secretFormId }] };
    for (const name of ['Gemini', 'Google', 'Antigravity'])
      await refusal(runtimes.addAcpAgent({ ...args, name }), 'runtime.blocked_by_policy');
    for (const key of [
      'PATH',
      'claude_config_dir',
      'GIT_CONFIG_SYSTEM',
      'LC_ALL',
      'electron_run_as_node',
    ]) {
      await refusal(
        runtimes.addAcpAgent({ ...input, env: [{ key, secretFormId }] }),
        'runtime.blocked_by_policy',
      );
    }
    if (!backend.reconnect) throw new Error('Missing second window');
    const other = await backend.reconnect();
    await refusal(other.runtimes.addAcpAgent(args), 'secure_form.not_found');
    const { value } = await runtimes.addAcpAgent(args);
    expect(value.env).toEqual(['EXAMPLE_INPUT']);
    expect(JSON.stringify(value)).not.toContain(secretFormId);
    await refusal(runtimes.addAcpAgent(args), 'secure_form.answered');
    const invalid = { ...args, env: [...args.env, { key: 'example_input', secretFormId }] };
    await expect(runtimes.addAcpAgent(invalid)).rejects.toBeInstanceOf(ContractViolation);
  } finally {
    await backend.close();
  }
});
