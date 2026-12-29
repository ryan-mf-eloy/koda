import type { IntegrationPolicyDeps } from '../policy';
import { KodaError } from '../../kernel';
import * as z from 'zod';
import { malformed, send } from './http';
import { LINEAR, linearClient } from './linear-api';
import type { AccountEventDeps } from './ports';
import { OrganizationsSchema, SENTRY } from './sentry';
import { STRIPE } from './stripe';

/**
 * Checks the separate API credential of Linear, Sentry and Stripe with one read (L16 §5.13). These
 * accounts are named by the person and store no vendor id, so nothing can be compared: the
 * credential is accepted for the account it was entered for.
 */
interface Deps extends Pick<AccountEventDeps, 'transport' | 'clock'> {
  externalId(accountId: string): string;
  resolve(ref: string, origin: string): string;
}
type Probe = IntegrationPolicyDeps['probeApi'];

const ORIGINS: Readonly<Record<string, string>> = {
  linear: LINEAR,
  sentry: SENTRY,
  stripe: STRIPE,
};

export function eventApiProbe(deps: Deps, otherwise: Probe): Probe {
  return async (input) => {
    const { id, accountId, ref } = input;
    const origin = ORIGINS[id];
    if (origin === undefined) return otherwise(input);
    const token = deps.resolve(ref, origin);
    if (token === '' || /\s/.test(token))
      throw new KodaError('integrations.api_credential_invalid');
    const signal = input.signal ?? new AbortController().signal;
    const scopes: string[] = [];
    if (id === 'linear') {
      await linearClient(deps, () => token, signal).viewer();
      scopes.push('read');
    } else {
      const { data } = await send(deps, {
        origin,
        path: id === 'sentry' ? '/api/0/organizations/' : '/v1/events',
        query: id === 'sentry' ? [] : [['limit', '1']],
        headers: { authorization: `Bearer ${token}` },
        secret: token,
        signal,
      });
      const known =
        id === 'sentry' ? OrganizationsSchema : z.object({ data: z.array(z.unknown()) });
      if (!known.safeParse(data).success) throw malformed();
      scopes.push(id === 'sentry' ? 'event:read' : 'events:read');
    }
    return { externalId: deps.externalId(accountId), scopes, allowedOrigins: [origin] };
  };
}
