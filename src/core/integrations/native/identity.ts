import * as z from 'zod';
import { invalid, unavailable } from './auth';
import { github, gitlabUser } from './forge';
import type { Client } from './request';
import type { IntegrationIdentity } from '../ports';
import { KodaError } from '../../kernel';

export const label = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[^\p{Cc}]+$/u);
export const identifier = z.union([label, z.int().nonnegative()]).transform(String);
export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  return result.success ? result.data : invalid();
}
const name = label.nullish();
async function githubIdentity(c: Client) {
  const call = github(c);
  const { data, headers } = await call('GET /user');
  const user = parse(
    z.object({ id: identifier, login: label, name, email: label.nullish() }),
    data,
  );
  let primary = user.email;
  if (primary === null) {
    try {
      const reply = await call('GET /user/emails');
      primary = parse(z.array(z.object({ email: label, primary: z.boolean() })), reply.data).find(
        (e) => e.primary,
      )?.email;
    } catch (e) {
      if (!(e instanceof KodaError && e.code === 'integrations.scope_missing')) throw e;
    }
  }
  const scopes = (headers.get('x-oauth-scopes') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    externalId: user.id,
    name: user.name ?? primary ?? user.login,
    handle: user.login,
    scopes: parse(z.array(label).max(256), scopes),
  };
}
export async function identity(c: Client): Promise<IntegrationIdentity> {
  switch (c.id) {
    case 'github':
      return githubIdentity(c);
    case 'gitlab': {
      const user = parse(z.object({ id: identifier, username: label, name }), await gitlabUser(c));
      return { externalId: user.id, name: user.name ?? user.username, handle: user.username };
    }
    case 'bitbucket': {
      const user = parse(
        z.object({ uuid: label, display_name: label, nickname: label.optional() }),
        (await c.json('/2.0/user')).data,
      );
      return { externalId: user.uuid, name: user.display_name, handle: user.nickname ?? user.uuid };
    }
    default:
      return unavailable();
  }
}
