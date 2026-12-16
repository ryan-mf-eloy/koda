import { Octokit } from 'octokit';
import { Users } from '@gitbeaker/rest';
import type { Client } from './request';
import { unavailable } from './auth';

export function github(c: Client) {
  const baseUrl = c.origin === 'https://api.github.com' ? c.origin : c.origin + '/api/v3';
  const sdk = new Octokit({
    baseUrl,
    retry: { enabled: false },
    throttle: { enabled: false },
    request: { fetch: unavailable },
  });
  return async (route: string, args: Record<string, unknown> = {}) => {
    const request = sdk.request.endpoint(route, args);
    return c.json(request.url, {
      method: request.method,
      headers: {
        Accept: 'application/vnd.github+json',
        ...(request.body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(request.body ? { body: JSON.stringify(request.body) } : {}),
    });
  };
}
export function gitlabUser(c: Client) {
  const users = new Users({
    host: c.origin,
    queryTimeout: 0,
    requesterFn: () => ({
      async get<T>(endpoint: string) {
        const response = await c.json('/api/v4/' + endpoint);
        return { status: response.status, body: response.data as T, headers: {} };
      },
      post: unavailable,
      put: unavailable,
      patch: unavailable,
      delete: unavailable,
    }),
  });
  return users.showCurrentUser();
}
