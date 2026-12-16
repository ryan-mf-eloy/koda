import type { InputOf } from '../../procedures';
import type { IntegrationConnectEvent } from '@koda/contracts/entities/connection-flows';
import type { MockContext } from '../handlers/types';
import { KodaError } from '@koda/contracts/errors';
import { fail, result } from '../kernel';
import { account } from './catalogue';
import { publish } from './accounts';
import { Journal } from './stream';
import type { Probe } from './state';
import { type Handlers, ok, privateForm, ttl } from './shared';

function probe(ctx: MockContext, flowId: string, read = false) {
  const row = ctx.state.connections.probes.get(flowId);
  if (!row || row.clientId !== ctx.clientId) fail('rpc.invalid_input');
  if (!row.events.end && row.until <= ctx.kernel.now()) {
    row.events.append({ state: 'cancelled' });
    row.events.finish();
  }
  if (row.events.end && !read) fail('rpc.invalid_input');
  return row;
}
function complete(ctx: MockContext, row: Probe, name: string, handle: string) {
  const entry = ctx.state.connections.entry(row.id);
  const { accounts } = entry.view;
  const existing = accounts.find((a) => (a.handle || a.name) === (handle || name));
  if (row.mode.kind === 'reconnect' && existing?.id !== row.mode.accountId) {
    row.events.append({
      state: 'failed',
      error: new KodaError('integrations.account_mismatch').toJSON(),
    });
    row.events.finish();
    return ctx.kernel.head;
  }
  const accountId = existing?.id ?? ctx.kernel.newId('acc');
  if (existing) {
    existing.status = 'connected';
    existing.method = row.method;
    delete existing.statusReason;
  } else
    accounts.push({
      id: accountId,
      name,
      handle,
      status: 'connected',
      connectedAt: ctx.kernel.iso(),
      agentIds: [],
      isDefault: !accounts.length,
      method: row.method,
      allowOnHosts: false,
      apiCredentialSet: false,
      apiScopes: [],
    });
  const receipt = publish(ctx, entry);
  row.events.append({
    state: 'completed',
    accountId,
    ...(existing && row.mode.kind !== 'reconnect'
      ? { notice: { key: 'integrations.account_exists' } }
      : {}),
  });
  row.events.finish();
  return receipt.changeSeq;
}

const allowedOptions = new Set([
  'clientId',
  'baseUrl',
  'region',
  'secretFormId',
  'agentId',
  'tenant',
  'project',
  'email',
  'account',
]);
type Start = InputOf<'integrations.startConnect'>;
function begin(ctx: MockContext, { id, method, mode, input }: Start) {
  if (input && Object.keys(input).some((key) => !allowedOptions.has(key)))
    fail('rpc.invalid_input');
  const { connections } = ctx.state;
  const { view, methods } = connections.entry(id);

  const original =
    mode.kind === 'reconnect' ? account(connections.entry(id), mode.accountId) : undefined;

  if (ctx.state.vault.state !== 'unlocked') fail('vault.locked');
  const secret = input?.secretFormId;
  const manual = ['token', 'connection-string', 'secret-url', 'client-credentials'].includes(
    method,
  );

  if (method === 'byo-oauth' && !input?.clientId) fail('rpc.invalid_input');
  const form = secret
    ? privateForm(
        ctx,
        secret,
        'integration-connect',
        id,
        method === 'byo-oauth' ? 'integrations.client' : 'integrations.connect',
      )
    : undefined;

  return { connections, manual, original, view, methods, form };
}
function advance(
  ctx: MockContext,
  row: Probe,
  { form, manual, original, view }: ReturnType<typeof begin>,
) {
  const { events, method } = row;
  if (form) form.claimed = true;
  if (method.includes('oauth'))
    events.append(
      { state: 'opening-browser' },
      { state: 'awaiting-user' },
      { state: 'exchanging' },
    );
  if (method === 'device')
    events.append(
      {
        state: 'awaiting-user',
        deviceCode: {
          userCode: 'DEMO-ONLY',
          verificationUri: 'https://fixture.invalid/device',
          expiresAt: new Date(row.until).toISOString(),
        },
      },
      { state: 'exchanging' },
    );
  events.append({ state: 'probing-identity' });
  if (form && form.outcome !== 'ok') {
    events.append({
      state: 'failed',
      error: new KodaError('integrations.api_credential_invalid').toJSON(),
    });
    events.finish();
  } else if (manual) events.append({ state: 'needs-name' });
  else complete(ctx, row, original?.name ?? view.name, original?.handle ?? '@fixture');
}
export const connectHandlers = {
  'integrations.startConnect': (input, ctx) => {
    const { id, method, mode } = input;
    const prepared = begin(ctx, input);
    const { connections, methods, manual, form, view, original } = prepared;
    connections.cancelConnect(id);
    if ([...connections.probes.values()].filter((p) => !p.events.end).length >= 3)
      fail('integrations.limit_reached');
    const flowId = ctx.kernel.newId('flow');
    const events = new Journal<IntegrationConnectEvent>();
    const row = { id, method, mode, events, clientId: ctx.clientId, until: ctx.kernel.now() + ttl };
    events.deadline(ctx, ttl, { state: 'cancelled' });
    connections.probes.set(flowId, row);
    function failed(code: 'integrations.method_unavailable' | 'integrations.limit_reached') {
      events.append({ state: 'failed', error: new KodaError(code).toJSON() });
      events.finish();
      return result({ flowId }, ctx.kernel.head);
    }
    const chosen = methods.find((m) => m.type === method && m.available);
    if (!chosen || (manual && !form) || (mode.kind === 'add' && !view.multiAccount))
      return failed('integrations.method_unavailable');
    const required = chosen.fields?.filter((f) => f.secret) ?? [];
    if (
      form &&
      (required.length !== form.fieldNames.length ||
        required.some((f) => !form.secretFields.includes(f.name)))
    )
      return failed('integrations.method_unavailable');
    if (!original && view.accounts.length >= (view.multiAccount ? 10 : 1))
      return failed('integrations.limit_reached');
    advance(ctx, row, prepared);
    return result({ flowId }, ctx.kernel.head);
  },
  'integrations.connectFlow': ({ flowId, streamId }, ctx) =>
    probe(ctx, flowId, true).events.read(ctx, streamId),
  'integrations.cancelConnect': ({ flowId }, ctx) => {
    const row = probe(ctx, flowId, true);
    if (!row.events.end) ctx.state.connections.cancelConnect(row.id);
    return result(ok, ctx.kernel.head);
  },
  'integrations.nameAccount': ({ flowId, name, handle }, ctx) => {
    const row = probe(ctx, flowId);
    if (
      row.events.entries.at(-1)?.state !== 'needs-name' ||
      !name.trim() ||
      /[\r\n]/.test(name + handle)
    )
      fail('rpc.invalid_input');
    return result(ok, complete(ctx, row, name.trim(), handle.trim()));
  },
} satisfies Handlers;
